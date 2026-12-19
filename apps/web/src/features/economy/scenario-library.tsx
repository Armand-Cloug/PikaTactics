'use client';

import type { EconomySide } from '@pika-tactics/economy-engine';
import {
  Badge,
  Button,
  Callout,
  Dialog,
  DialogContent,
  DialogTrigger,
  EmptyState,
  Field,
  Input,
  NativeSelect,
  SideBadge,
  cn,
} from '@pika-tactics/ui';
import { Coins, Plus } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { ApiClientError, apiFetch } from '@/lib/api-client';
import type { EconomyScenarioDetail, EconomyScenarioSummary } from '@/lib/api-types';
import { conflictReason } from './economy-meta';

export interface EconomySpace {
  key: string;
  label: string;
  url: string;
  teamSlug: string | null;
  canCreate: boolean;
}

/** Scénarios d'achat par espace (personnel, équipes). */
export function ScenarioLibrary({
  spaces,
  initialSpace,
  initialScenarios,
  hasRules,
}: {
  spaces: EconomySpace[];
  initialSpace: string;
  initialScenarios: EconomyScenarioSummary[];
  hasRules: boolean;
}) {
  const t = useTranslations('economy');
  const format = useFormatter();
  const toMessage = useErrorMessage();
  const [spaceKey, setSpaceKey] = useState(initialSpace);
  const [result, setResult] = useState({
    key: initialSpace,
    scenarios: initialScenarios,
    error: null as string | null,
  });
  const space = spaces.find((candidate) => candidate.key === spaceKey) ?? spaces[0];
  const loading = result.key !== space?.key;

  useEffect(() => {
    if (!space || result.key === space.key) return;
    let cancelled = false;
    apiFetch<{ scenarios: EconomyScenarioSummary[] }>(space.url)
      .then((response) => {
        if (!cancelled) setResult({ key: space.key, scenarios: response.scenarios, error: null });
      })
      .catch((caught: unknown) => {
        if (!cancelled) setResult({ key: space.key, scenarios: [], error: toMessage(caught) });
      });
    return () => {
      cancelled = true;
    };
  }, [space, result.key, toMessage]);

  if (!space) return null;
  const canCreate = space.canCreate && hasRules;

  return (
    <div className="grid gap-5 lg:grid-cols-[14rem_1fr]">
      <nav aria-label={t('spaces')} className="grid content-start gap-1">
        <p className="eyebrow px-2 pb-1">{t('spaces')}</p>
        {spaces.map((candidate) => {
          const active = candidate.key === space.key;
          return (
            <button
              key={candidate.key}
              type="button"
              aria-current={active ? 'true' : undefined}
              onClick={() => setSpaceKey(candidate.key)}
              className={cn(
                'rounded-md px-3 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-accent',
                active ? 'bg-raised text-fg' : 'text-fg-2 hover:bg-raised/60 hover:text-fg',
              )}
            >
              <span className="block truncate">{candidate.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono text-xs text-fg-2" aria-live="polite">
            {loading ? t('loading') : t('count', { count: result.scenarios.length })}
          </p>
          {canCreate ? <CreateScenarioDialog space={space} /> : null}
        </div>
        {space.teamSlug && !space.canCreate ? (
          <Callout tone="info">{t('readOnlySpace')}</Callout>
        ) : null}
        {result.error ? (
          <Callout tone="danger" role="alert">
            {result.error}
          </Callout>
        ) : null}
        {!loading && result.scenarios.length === 0 ? (
          <EmptyState
            icon={<Coins />}
            title={t('emptyTitle')}
            description={t('emptyText')}
            action={canCreate ? <CreateScenarioDialog space={space} /> : undefined}
          />
        ) : (
          <ul
            className={cn(
              'grid gap-3 sm:grid-cols-2 xl:grid-cols-3',
              loading ? 'opacity-60 transition-opacity' : '',
            )}
          >
            {result.scenarios.map((scenario) => (
              <li
                key={scenario.id}
                className="group relative flex flex-col gap-2 rounded-md border border-line bg-bg-2 p-4 transition-colors hover:border-line-strong"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <SideBadge side={scenario.side} />
                  <Badge>{t('roundShort', { round: scenario.round })}</Badge>
                  <Badge tone={scenario.ruleSet.status === 'ACTIVE' ? 'neutral' : 'danger'}>
                    {t('ruleSetVersion', { version: scenario.ruleSet.version })}
                  </Badge>
                </div>
                <h3 className="font-display text-lg font-bold uppercase leading-tight tracking-wide text-fg">
                  <Link
                    href={`/economy/${scenario.id}`}
                    className="after:absolute after:inset-0 focus-visible:outline-none group-focus-within:text-accent"
                  >
                    {scenario.title}
                  </Link>
                </h3>
                {scenario.strategy ? (
                  <p className="truncate text-xs text-fg-2">
                    {t('linkedStrategy', { title: scenario.strategy.title })}
                  </p>
                ) : null}
                <p className="mt-auto font-mono text-xs text-fg-3">
                  {format.dateTime(new Date(scenario.updatedAt), { dateStyle: 'medium' })}
                  {scenario.updatedBy ? ` · ${scenario.updatedBy.name}` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function CreateScenarioDialog({ space }: { space: EconomySpace }) {
  const t = useTranslations('economy');
  const tc = useTranslations('common');
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [side, setSide] = useState<EconomySide>('T');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const created = await apiFetch<EconomyScenarioDetail>(space.url, {
          method: 'POST',
          json: { title: title.trim(), side },
        });
        router.push(`/economy/${created.id}`);
      } catch (caught) {
        const reason = conflictReason(caught);
        if (reason === 'NO_ACTIVE_RULESET') setError(t('noRulesTitle'));
        else if (caught instanceof ApiClientError && caught.status === 409) setError(t('quota'));
        else setError(toMessage(caught));
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="primary">
          <Plus aria-hidden />
          {t('new')}
        </Button>
      </DialogTrigger>
      <DialogContent title={t('new')} description={t('newHint')} closeLabel={tc('close')}>
        <form onSubmit={submit} className="grid gap-4">
          <Field label={t('fields.title')}>
            {(field) => (
              <Input
                {...field}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                minLength={2}
                maxLength={80}
                required
              />
            )}
          </Field>
          <Field label={t('fields.side')}>
            {(field) => (
              <NativeSelect
                {...field}
                value={side}
                onChange={(event) => setSide(event.target.value === 'CT' ? 'CT' : 'T')}
              >
                <option value="T">{t('sideLong.T')}</option>
                <option value="CT">{t('sideLong.CT')}</option>
              </NativeSelect>
            )}
          </Field>
          {error ? (
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {tc('cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={pending}>
              {t('create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
