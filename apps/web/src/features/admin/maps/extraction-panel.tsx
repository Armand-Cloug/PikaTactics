'use client';

import {
  Badge,
  Button,
  Callout,
  Panel,
  PanelHeader,
  Switch,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  cn,
} from '@pika-tactics/ui';
import { Check, Circle, Download, LoaderCircle, Square, X } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useId, useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { ApiClientError, apiFetch } from '@/lib/api-client';
import type {
  ExtractionKind,
  MapExtractionJob,
  MapExtractionOverview,
  MapExtractionStatus,
  MapExtractionStep,
} from '@/lib/api-types';

const ENDPOINT = '/api/v1/admin/map-extractions';
const STEPS: MapExtractionStep[] = ['connect', 'manifest', 'index', 'download', 'decode', 'import'];
const ERROR_CODES = ['INTERRUPTED', 'STOPPED'] as const;
const STATUS_TONE: Record<MapExtractionStatus, 'neutral' | 'accent' | 'success' | 'danger'> = {
  QUEUED: 'neutral',
  RUNNING: 'accent',
  SUCCEEDED: 'success',
  FAILED: 'danger',
  CANCELLED: 'neutral',
};

const isActive = (job: MapExtractionJob | undefined) =>
  job !== undefined && (job.status === 'QUEUED' || job.status === 'RUNNING');

function serviceReason(error: unknown): 'OFFLINE' | 'NOT_CONFIGURED' | null {
  if (!(error instanceof ApiClientError) || error.status !== 503) return null;
  const details = error.payload?.details;
  if (typeof details === 'object' && details !== null && 'reason' in details) {
    const reason = (details as { reason: unknown }).reason;
    if (reason === 'OFFLINE' || reason === 'NOT_CONFIGURED') return reason;
  }
  return null;
}

/**
 * Extraction automatique depuis les fichiers du jeu : radars (ADR 0012) ou
 * référentiel économique (ADR 0018). Déclenchement manuel, suivi des étapes,
 * résultat, historique.
 */
export function ExtractionPanel({
  initial,
  kind = 'MAPS',
}: {
  initial: MapExtractionOverview;
  kind?: ExtractionKind;
}) {
  const t = useTranslations('adminMaps.extraction');
  const tk = useTranslations(
    kind === 'ECONOMY' ? 'adminEconomy.extraction' : 'adminMaps.extraction',
  );
  const listUrl = kind === 'ECONOMY' ? `${ENDPOINT}?kind=ECONOMY` : ENDPOINT;
  const format = useFormatter();
  const toMessage = useErrorMessage();
  const router = useRouter();
  const switchId = useId();
  const [data, setData] = useState(initial);
  const [activateNew, setActivateNew] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const current = data.jobs[0];
  const active = isActive(current);
  const { extractor } = data;

  // Suivi : toutes les 2 s pendant une extraction, sinon état du service toutes les 15 s.
  useEffect(() => {
    let stopped = false;
    const timer = setInterval(
      async () => {
        try {
          const next = await apiFetch<MapExtractionOverview>(listUrl);
          if (stopped) return;
          setData(next);
          // Fin d'extraction : rafraîchir le tableau des cartes (rendu serveur).
          if (active && !isActive(next.jobs[0])) router.refresh();
        } catch {
          // Nouvel essai au cycle suivant.
        }
      },
      active ? 2000 : 15000,
    );
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [active, router, listUrl]);

  function describe(failure: unknown): string {
    const reason = serviceReason(failure);
    if (reason === 'OFFLINE') return t('offlineHint');
    if (reason === 'NOT_CONFIGURED') return t('notConfiguredHint');
    if (failure instanceof ApiClientError && failure.status === 409) return t('alreadyRunning');
    return toMessage(failure);
  }

  function run(action: () => Promise<unknown>) {
    setError(null);
    startTransition(async () => {
      try {
        await action();
        setData(await apiFetch<MapExtractionOverview>(listUrl));
      } catch (failure) {
        setError(describe(failure));
        try {
          setData(await apiFetch<MapExtractionOverview>(listUrl));
        } catch {
          // État conservé.
        }
      }
    });
  }

  const statusBadge = !extractor.configured ? (
    <Badge>{t('service.notConfigured')}</Badge>
  ) : extractor.online ? (
    <Badge tone="success">{t('service.online')}</Badge>
  ) : (
    <Badge tone="danger">{t('service.offline')}</Badge>
  );

  return (
    <Panel aria-labelledby={`${switchId}-title`}>
      <PanelHeader
        title={<span id={`${switchId}-title`}>{tk('title')}</span>}
        actions={statusBadge}
      />
      <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="space-y-4">
          <p className="text-sm text-fg-2">{tk('lead')}</p>
          {!extractor.configured ? (
            <Callout tone="info">{t('notConfiguredHint')}</Callout>
          ) : !extractor.online ? (
            <Callout tone="warning">{t('offlineHint')}</Callout>
          ) : null}
          {kind === 'MAPS' ? (
            <div className="flex items-start gap-3">
              <Switch
                id={switchId}
                checked={activateNew}
                onCheckedChange={setActivateNew}
                disabled={active || pending}
                aria-describedby={`${switchId}-hint`}
              />
              <div>
                <label htmlFor={switchId} className="text-sm font-medium text-fg">
                  {t('activateNew')}
                </label>
                <p id={`${switchId}-hint`} className="text-xs text-fg-3">
                  {t('activateNewHint')}
                </p>
              </div>
            </div>
          ) : null}
          <Button
            onClick={() =>
              run(() =>
                apiFetch(ENDPOINT, {
                  method: 'POST',
                  json: kind === 'MAPS' ? { activateNew } : { kind },
                }),
              )
            }
            disabled={!extractor.online || active || pending}
          >
            <Download aria-hidden />
            {tk('start')}
          </Button>
          {error ? (
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          ) : null}
        </div>
        <div aria-live="polite">
          {current ? (
            <JobDetail
              job={current}
              pending={pending}
              onCancel={() =>
                run(() =>
                  apiFetch(`${ENDPOINT}/${encodeURIComponent(current.id)}/cancel`, {
                    method: 'POST',
                  }),
                )
              }
            />
          ) : (
            <p className="text-sm text-fg-3">{t('historyEmpty')}</p>
          )}
        </div>
      </div>
      {data.jobs.length > 1 ? (
        <div className="border-t border-line">
          <h3 className="px-5 pt-4 font-display text-sm font-bold uppercase tracking-wider text-fg-2">
            {t('history')}
          </h3>
          <Table>
            <THead>
              <tr>
                <TH>{t('date')}</TH>
                <TH>{t('status')}</TH>
                <TH className="hidden md:table-cell">{t('requestedBy')}</TH>
                <TH className="hidden md:table-cell">{t('buildColumn')}</TH>
                <TH>{t('result')}</TH>
              </tr>
            </THead>
            <TBody>
              {data.jobs.slice(1).map((job) => (
                <TR key={job.id}>
                  <TD className="font-mono text-xs text-fg-2">
                    {format.dateTime(new Date(job.createdAt), {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </TD>
                  <TD>
                    <Badge tone={STATUS_TONE[job.status]}>{t(`statusLabel.${job.status}`)}</Badge>
                  </TD>
                  <TD className="hidden text-sm md:table-cell">{job.requestedBy?.name ?? '—'}</TD>
                  <TD className="hidden font-mono text-xs text-fg-2 md:table-cell">
                    {job.gameBuild ?? '—'}
                  </TD>
                  <TD className="text-xs text-fg-2">
                    <Summary job={job} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      ) : null}
    </Panel>
  );
}

function Summary({ job }: { job: MapExtractionJob }) {
  const t = useTranslations('adminMaps.extraction');
  const te = useTranslations('adminEconomy.extraction');
  const count = (outcome: string) => job.results.filter((row) => row.outcome === outcome).length;
  if (job.results.length === 0) return <>—</>;
  if (job.kind === 'ECONOMY') {
    const row = job.results[0];
    return row ? (
      <>
        {te(`summary.${row.outcome === 'created' ? 'created' : 'unchanged'}`, {
          version: row.name,
        })}
      </>
    ) : (
      <>—</>
    );
  }
  return (
    <>
      {t('summary', {
        created: count('created'),
        updated: count('updated'),
        unchanged: count('unchanged'),
      })}
    </>
  );
}

function JobDetail({
  job,
  pending,
  onCancel,
}: {
  job: MapExtractionJob;
  pending: boolean;
  onCancel: () => void;
}) {
  const t = useTranslations('adminMaps.extraction');
  const format = useFormatter();
  const active = isActive(job);
  const currentIndex = job.step ? STEPS.indexOf(job.step) : -1;
  const knownError = ERROR_CODES.find((code) => code === job.error);

  function stepState(index: number): 'done' | 'current' | 'failed' | 'pending' {
    if (job.status === 'SUCCEEDED') return 'done';
    if (index < currentIndex) return 'done';
    if (index === currentIndex) {
      if (job.status === 'RUNNING') return 'current';
      if (job.status === 'FAILED' || job.status === 'CANCELLED') return 'failed';
    }
    return 'pending';
  }

  return (
    <div className="space-y-4 rounded-md border border-line bg-bg p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[job.status]}>{t(`statusLabel.${job.status}`)}</Badge>
        <span className="font-mono text-xs text-fg-2">
          {format.dateTime(new Date(job.createdAt), { dateStyle: 'short', timeStyle: 'short' })}
        </span>
        {job.gameBuild ? (
          <span className="font-mono text-xs text-fg-2">
            {t('build', { build: job.gameBuild })}
          </span>
        ) : null}
        {active ? (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={onCancel}
            disabled={pending || job.cancelRequested}
          >
            <Square aria-hidden />
            {job.cancelRequested ? t('cancelling') : t('cancel')}
          </Button>
        ) : null}
      </div>

      {job.status === 'QUEUED' ? (
        <p className="text-sm text-fg-2">{t('queued')}</p>
      ) : (
        <ol className="space-y-1.5">
          {STEPS.map((step, index) => {
            const state = stepState(index);
            return (
              <li
                key={step}
                className={cn(
                  'flex items-center gap-2 text-sm',
                  state === 'pending' ? 'text-fg-3' : 'text-fg',
                )}
                aria-current={state === 'current' ? 'step' : undefined}
              >
                {state === 'done' ? (
                  <Check className="size-4 text-success" aria-hidden />
                ) : state === 'current' ? (
                  <LoaderCircle
                    className="size-4 text-accent motion-safe:animate-spin"
                    aria-hidden
                  />
                ) : state === 'failed' ? (
                  <X className="size-4 text-danger" aria-hidden />
                ) : (
                  <Circle className="size-4" aria-hidden />
                )}
                <span>{t(`steps.${step}`)}</span>
                <span className="sr-only">{t(`stepState.${state}`)}</span>
                {state === 'current' && job.total > 0 ? (
                  <span className="font-mono text-xs text-fg-2">
                    {t('stepProgress', { done: job.done, total: job.total })}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      {job.downloadedBytes > 0 ? (
        <p className="font-mono text-xs text-fg-2">
          {t('downloaded', {
            size: format.number(job.downloadedBytes / 1_000_000, { maximumFractionDigits: 1 }),
          })}
        </p>
      ) : null}

      {job.error ? (
        <Callout tone="danger">
          {knownError ? t(`errorCode.${knownError}`) : t('errorTechnical', { message: job.error })}
        </Callout>
      ) : null}

      {job.results.length > 0 && job.kind === 'ECONOMY' ? (
        <p className="text-sm text-fg-2">
          <Summary job={job} />
        </p>
      ) : null}

      {job.results.length > 0 && job.kind !== 'ECONOMY' ? (
        <div className="space-y-2">
          <p className="text-sm text-fg-2">
            <Summary job={job} />
          </p>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {job.results.map((row) => (
              <li key={row.slug} className="flex items-center justify-between gap-2 text-sm">
                <Link href={`/admin/maps/${row.slug}`} className="truncate hover:text-accent">
                  {row.name} <span className="font-mono text-xs text-fg-3">{row.slug}</span>
                </Link>
                <Badge
                  tone={
                    row.outcome === 'created'
                      ? 'success'
                      : row.outcome === 'updated'
                        ? 'accent'
                        : 'neutral'
                  }
                >
                  {t(`outcome.${row.outcome}`)}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {job.skipped.length > 0 ? (
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-fg-3">
            {t('skippedTitle')}
          </p>
          <ul className="mt-1 space-y-0.5 text-xs text-fg-2">
            {job.skipped.map((row) => (
              <li key={row.name}>
                <span className="font-mono">{row.name}</span> — {t(`skipReason.${row.reason}`)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
