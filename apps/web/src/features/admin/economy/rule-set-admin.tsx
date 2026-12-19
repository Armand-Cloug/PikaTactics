'use client';

import {
  DOCUMENTED_KEYS,
  documentedValue,
  type DocumentedKey,
  type RulesDiff,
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
  PanelHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '@pika-tactics/ui';
import { CheckCircle2, Copy, Trash2 } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import {
  conflictReason,
  formatMoney,
  itemsByCategory,
  type UiLocale,
} from '@/features/economy/economy-meta';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { ApiClientError, apiFetch } from '@/lib/api-client';
import type { AdminRuleSetDetail } from '@/lib/api-types';

const BASE = '/api/v1/admin/economy/rule-sets';
const STATUS_TONE = { DRAFT: 'accent', ACTIVE: 'success', ARCHIVED: 'neutral' } as const;

/** Valeurs possibles des paramètres à choix (les autres sont des nombres). */
const CHOICE_KEYS = [
  'decrement',
  'reset',
  'false',
  'true',
  'any-loss-after-plant',
  'defuse-only',
  'no-reward',
  'loss-bonus',
] as const;
type ChoiceKey = (typeof CHOICE_KEYS)[number];
const isChoice = (value: string): value is ChoiceKey =>
  (CHOICE_KEYS as readonly string[]).includes(value);

const CHOICES: Partial<Record<DocumentedKey, readonly ChoiceKey[]>> = {
  'lossBonus.onWin': ['decrement', 'reset'],
  'match.overtime.switchAtStart': ['false', 'true'],
  'behaviors.plantBonus': ['any-loss-after-plant', 'defuse-only'],
  'behaviors.timeExpiredSurvivors': ['no-reward', 'loss-bonus'],
};

/**
 * Une version du référentiel économique : paramètres à confirmer (avec
 * source), règles lues dans les fichiers du jeu, écarts, objets, provenance,
 * activation.
 */
export function RuleSetAdmin({ initial }: { initial: AdminRuleSetDetail }) {
  const t = useTranslations('adminEconomy');
  const tc = useTranslations('common');
  const format = useFormatter();
  const locale = useLocale() as UiLocale;
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [ruleSet, setRuleSet] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [confirmVersion, setConfirmVersion] = useState('');
  const draft = ruleSet.status === 'DRAFT';
  const { rules } = ruleSet;

  function describe(failure: unknown): string {
    if (conflictReason(failure) === 'UNCONFIRMED') return t('activateBlocked');
    if (failure instanceof ApiClientError && failure.status === 409) return t('conflict');
    return toMessage(failure);
  }

  function run(action: () => Promise<void>) {
    setError(null);
    startTransition(async () => {
      try {
        await action();
      } catch (failure) {
        setError(describe(failure));
      }
    });
  }

  const diff = ruleSet.diffFromActive ?? ruleSet.changes;

  return (
    <div className="space-y-4">
      <p>
        <Link href="/admin/economy" className="text-sm text-fg-2 hover:text-fg">
          ← {t('backToList')}
        </Link>
      </p>
      <Panel>
        <PanelHeader
          title={t('versionTitle', { version: ruleSet.version })}
          actions={
            <Badge tone={STATUS_TONE[ruleSet.status]}>{t(`statusLabel.${ruleSet.status}`)}</Badge>
          }
        />
        <PanelBody className="grid gap-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-xs text-fg-2">{t('gameBuild')}</dt>
              <dd className="font-mono">{ruleSet.gameBuild ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-fg-2">{t('manifest')}</dt>
              <dd className="truncate font-mono text-xs">{ruleSet.manifestId ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-fg-2">{t('extractedAt')}</dt>
              <dd>
                {ruleSet.extractedAt
                  ? format.dateTime(new Date(ruleSet.extractedAt), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })
                  : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-fg-2">{t('activated')}</dt>
              <dd>
                {ruleSet.activatedAt
                  ? `${format.dateTime(new Date(ruleSet.activatedAt), { dateStyle: 'medium' })}${
                      ruleSet.activatedBy ? ` · ${ruleSet.activatedBy.name}` : ''
                    }`
                  : '—'}
              </dd>
            </div>
          </dl>
          <p className="text-xs text-fg-3">
            {t('scenarioCount', { count: ruleSet.scenarioCount })}
          </p>
          <div className="flex flex-wrap gap-2">
            {ruleSet.status !== 'ACTIVE' ? (
              <Dialog>
                <DialogTrigger asChild>
                  <Button variant="primary" disabled={ruleSet.unconfirmed.length > 0}>
                    <CheckCircle2 aria-hidden />
                    {t('activate')}
                  </Button>
                </DialogTrigger>
                <DialogContent
                  title={t('activateTitle', { version: ruleSet.version })}
                  description={t('activateText')}
                  closeLabel={tc('close')}
                >
                  <form
                    className="grid gap-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      run(async () => {
                        const next = await apiFetch<AdminRuleSetDetail>(
                          `${BASE}/${ruleSet.id}/activate`,
                          {
                            method: 'POST',
                            json: { confirmVersion: Number(confirmVersion) },
                          },
                        );
                        setRuleSet(next);
                        router.refresh();
                      });
                    }}
                  >
                    <Field label={t('typeVersion', { version: ruleSet.version })}>
                      {(field) => (
                        <Input
                          {...field}
                          inputMode="numeric"
                          value={confirmVersion}
                          onChange={(event) => setConfirmVersion(event.target.value)}
                          autoComplete="off"
                        />
                      )}
                    </Field>
                    <Button
                      type="submit"
                      variant="primary"
                      loading={pending}
                      disabled={confirmVersion !== String(ruleSet.version)}
                    >
                      {t('activate')}
                    </Button>
                  </form>
                </DialogContent>
              </Dialog>
            ) : null}
            <Button
              variant="outline"
              onClick={() =>
                run(async () => {
                  const copy = await apiFetch<AdminRuleSetDetail>(`${BASE}/${ruleSet.id}/copy`, {
                    method: 'POST',
                  });
                  router.push(`/admin/economy/${copy.id}`);
                })
              }
              disabled={pending}
            >
              <Copy aria-hidden />
              {t('copy')}
            </Button>
            {draft && ruleSet.scenarioCount === 0 ? (
              <Button
                variant="ghost"
                onClick={() =>
                  run(async () => {
                    await apiFetch(`${BASE}/${ruleSet.id}`, { method: 'DELETE' });
                    router.push('/admin/economy');
                  })
                }
                disabled={pending}
              >
                <Trash2 aria-hidden />
                {t('deleteDraft')}
              </Button>
            ) : null}
          </div>
          {ruleSet.unconfirmed.length > 0 ? (
            <Callout
              tone="warning"
              title={t('unconfirmedTitle', { count: ruleSet.unconfirmed.length })}
            >
              {t('unconfirmedText')}
            </Callout>
          ) : null}
          {error ? (
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          ) : null}
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader title={t('documentedTitle')} />
        <PanelBody className="grid gap-2">
          <p className="text-sm text-fg-2">{t('documentedLead')}</p>
          <ul className="grid gap-2">
            {DOCUMENTED_KEYS.map((key) => (
              <DocumentedRow
                key={key}
                ruleSetId={ruleSet.id}
                documentedKey={key}
                value={documentedValue(rules, key)}
                status={rules.documented[key]}
                editable={draft}
                onSaved={setRuleSet}
                onError={(failure) => setError(describe(failure))}
              />
            ))}
          </ul>
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader title={t('rulesTitle')} />
        <PanelBody className="grid gap-2">
          <p className="text-xs text-fg-3">{t('rulesLead')}</p>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {(
              [
                ['startMoney', formatMoney(rules.money.start, locale)],
                ['maxMoney', formatMoney(rules.money.max, locale)],
                ['lossBase', formatMoney(rules.rewards.lossBase, locale)],
                ['lossStep', formatMoney(rules.rewards.lossStep, locale)],
                ['startingLosses', String(rules.lossBonus.startingLosses)],
                ['winElimination', formatMoney(rules.rewards.winElimination, locale)],
                ['winBomb', formatMoney(rules.rewards.winBombExploded, locale)],
                ['winDefuse', formatMoney(rules.rewards.winDefuse, locale)],
                ['winTime', formatMoney(rules.rewards.winTime, locale)],
                ['plantedLoss', formatMoney(rules.rewards.plantedLoss, locale)],
                ['bombPlanted', formatMoney(rules.rewards.bombPlanted, locale)],
                ['killDefault', formatMoney(rules.rewards.killDefault, locale)],
                ['grenadeLimits', `${rules.grenades.flashbang} / ${rules.grenades.total}`],
                ['maxRounds', String(rules.match.maxRounds)],
                ['taser', rules.taserAllowed ? tc('yes') : tc('no')],
              ] as const
            ).map(([key, value]) => (
              <div key={key} className="flex justify-between gap-3 border-b border-line py-1">
                <dt className="text-fg-2">{t(`rule.${key}`)}</dt>
                <dd className="font-mono text-xs">{value}</dd>
              </div>
            ))}
          </dl>
        </PanelBody>
      </Panel>

      <ChangesPanel diff={diff} live={ruleSet.diffFromActive !== null} />

      <Panel>
        <PanelHeader title={t('itemsTitle', { count: rules.items.length })} />
        <div className="overflow-x-auto">
          <Table>
            <THead>
              <tr>
                <TH>{t('item')}</TH>
                <TH>{t('category')}</TH>
                <TH>{t('sides')}</TH>
                <TH>{t('price')}</TH>
                <TH>{t('killAward')}</TH>
              </tr>
            </THead>
            <TBody>
              {itemsByCategory(rules.items).flatMap((group) =>
                group.items.map((item) => (
                  <TR key={item.id}>
                    <TD>
                      {item.name[locale]}
                      <span className="block font-mono text-[0.6875rem] text-fg-3">{item.id}</span>
                    </TD>
                    <TD className="text-xs">{t(`categories.${group.category}`)}</TD>
                    <TD className="text-xs">{item.sides.join(' / ')}</TD>
                    <TD className="font-mono text-xs">{formatMoney(item.price, locale)}</TD>
                    <TD className="font-mono text-xs">{formatMoney(item.killAward, locale)}</TD>
                  </TR>
                )),
              )}
            </TBody>
          </Table>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title={t('sourcesTitle')} />
        <PanelBody className="grid gap-3 text-sm">
          <ul className="grid gap-1">
            {ruleSet.sources.files.map((file) => (
              <li key={file.path} className="break-all font-mono text-xs text-fg-2">
                {file.path} — {t('fileSize', { size: format.number(file.bytes) })} — CRC32{' '}
                {file.crc32.toString(16).padStart(8, '0')}
              </li>
            ))}
          </ul>
          {ruleSet.sources.skipped.length > 0 ? (
            <div>
              <p className="text-xs font-medium text-fg-2">{t('skippedTitle')}</p>
              <ul className="mt-1 grid gap-0.5 text-xs text-fg-3">
                {ruleSet.sources.skipped.map((row) => (
                  <li key={row.id}>
                    <span className="font-mono">{row.id}</span> — {row.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className="text-xs text-fg-3">{t('sourcesNote')}</p>
        </PanelBody>
      </Panel>
    </div>
  );
}

function DocumentedRow({
  ruleSetId,
  documentedKey,
  value,
  status,
  editable,
  onSaved,
  onError,
}: {
  ruleSetId: string;
  documentedKey: DocumentedKey;
  value: string | number;
  status: { status: 'confirmed' | 'unconfirmed'; source: string | null };
  editable: boolean;
  onSaved: (next: AdminRuleSetDetail) => void;
  onError: (failure: unknown) => void;
}) {
  const t = useTranslations('adminEconomy');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const [source, setSource] = useState(status.source ?? '');
  const [pending, startTransition] = useTransition();
  const choices = CHOICES[documentedKey];
  const label = (raw: string | number) => {
    const text = String(raw);
    return isChoice(text) ? t(`choice.${text}`) : text;
  };

  function submit(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      try {
        const next = await apiFetch<AdminRuleSetDetail>(`${BASE}/${ruleSetId}/documented`, {
          method: 'PATCH',
          json: {
            key: documentedKey,
            value: choices ? draft : Number(draft),
            source: source.trim(),
          },
        });
        onSaved(next);
        setEditing(false);
      } catch (failure) {
        onError(failure);
      }
    });
  }

  return (
    <li className="grid gap-2 rounded-sm border border-line p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-fg">{t(`documented.${documentedKey}.label`)}</p>
          <p className="text-xs text-fg-3">{t(`documented.${documentedKey}.hint`)}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-sm">{label(value)}</span>
          <Badge tone={status.status === 'confirmed' ? 'success' : 'danger'}>
            {t(`documentedStatus.${status.status}`)}
          </Badge>
          {editable && !editing ? (
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              {status.status === 'confirmed' ? t('edit') : t('confirm')}
            </Button>
          ) : null}
        </div>
      </div>
      {status.source ? (
        <p className="text-xs text-fg-2">{t('sourceLabel', { source: status.source })}</p>
      ) : null}
      {editing ? (
        <form onSubmit={submit} className="grid gap-2 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
          <label className="grid gap-1 text-xs text-fg-2">
            {t('value')}
            {choices ? (
              <NativeSelect
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                className="h-9"
              >
                {choices.map((choice) => (
                  <option key={choice} value={choice}>
                    {t(`choice.${choice}`)}
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <Input
                type="number"
                min={0}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                className="h-9"
                required
              />
            )}
          </label>
          <label className="grid gap-1 text-xs text-fg-2">
            {t('source')}
            <Input
              value={source}
              onChange={(event) => setSource(event.target.value)}
              placeholder={t('sourcePlaceholder')}
              minLength={3}
              maxLength={300}
              className="h-9"
              required
            />
          </label>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={pending}>
              {t('confirm')}
            </Button>
          </div>
        </form>
      ) : null}
    </li>
  );
}

function ChangesPanel({ diff, live }: { diff: RulesDiff; live: boolean }) {
  const t = useTranslations('adminEconomy');
  const empty =
    diff.added.length + diff.removed.length + diff.items.length + diff.rules.length === 0;
  return (
    <Panel>
      <PanelHeader title={live ? t('diffActiveTitle') : t('changesTitle')} />
      <PanelBody className="grid gap-2 text-sm">
        {empty ? (
          <p className="text-fg-2">{t('noChanges')}</p>
        ) : (
          <>
            {diff.added.length > 0 ? (
              <p>
                <span className="text-fg-2">{t('added', { count: diff.added.length })} </span>
                <span className="font-mono text-xs">{diff.added.join(', ')}</span>
              </p>
            ) : null}
            {diff.removed.length > 0 ? (
              <p>
                <span className="text-fg-2">{t('removed', { count: diff.removed.length })} </span>
                <span className="font-mono text-xs">{diff.removed.join(', ')}</span>
              </p>
            ) : null}
            {diff.items.length + diff.rules.length > 0 ? (
              <ul className="grid gap-0.5 font-mono text-xs">
                {diff.items.map((change) => (
                  <li key={`${change.id}-${change.field}`}>
                    {change.id}.{change.field} : {String(change.from)} → {String(change.to)}
                  </li>
                ))}
                {diff.rules.map((change) => (
                  <li key={change.path}>
                    {change.path} : {String(change.from)} → {String(change.to)}
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </PanelBody>
    </Panel>
  );
}
