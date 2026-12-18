'use client';

import { boardDocumentSchema, type BoardDocument } from '@pika-tactics/tactical-engine';
import { MAX_STRATEGY_VERSIONS } from '@pika-tactics/validation';
import { Button, Callout, Dialog, DialogContent, Input, Label } from '@pika-tactics/ui';
import { GitCompareArrows, History, RotateCcw, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { ApiClientError, apiFetch } from '@/lib/api-client';
import type { StrategyDetail } from '@/lib/api-types';
import { useBoardApi } from './store';

interface VersionSummary {
  id: string;
  number: number;
  name: string;
  title: string;
  automatic: boolean;
  createdBy: { id: string; name: string } | null;
  createdAt: string;
}

interface Comparison {
  id: string;
  rows: { key: 'elements' | 'phases' | 'branches'; version: number; current: number }[];
  identical: boolean;
}

function compare(id: string, version: BoardDocument, current: BoardDocument): Comparison {
  return {
    id,
    rows: [
      { key: 'elements', version: version.elements.length, current: current.elements.length },
      { key: 'phases', version: version.phases.length, current: current.phases.length },
      { key: 'branches', version: version.branches.length, current: current.branches.length },
    ],
    identical: JSON.stringify(version) === JSON.stringify(current),
  };
}

/**
 * Historique des versions nommées (v0.3). Une version copie le document
 * **enregistré** : les modifications en cours sont enregistrées d'abord. Une
 * restauration crée côté serveur une version automatique de l'état courant.
 */
export function VersionsDialog({
  open,
  onOpenChange,
  ...props
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  strategyId: string;
  canEdit: boolean;
  flush: () => Promise<boolean>;
  onRestored: () => void;
}) {
  const t = useTranslations('board.versions');
  const tc = useTranslations('common');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t('title')} description={t('description')} closeLabel={tc('close')}>
        {/* Monté à chaque ouverture : état neuf, liste rechargée. */}
        <VersionsBody {...props} />
      </DialogContent>
    </Dialog>
  );
}

function VersionsBody({
  strategyId,
  canEdit,
  flush,
  onRestored,
}: {
  strategyId: string;
  canEdit: boolean;
  flush: () => Promise<boolean>;
  onRestored: () => void;
}) {
  const t = useTranslations('board.versions');
  const tc = useTranslations('common');
  const format = useFormatter();
  const toMessage = useErrorMessage();
  const api = useBoardApi();
  const nameId = useId();
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; action: 'restore' | 'delete' } | null>(null);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const base = `/api/v1/strategies/${strategyId}/versions`;

  const load = useCallback(async () => {
    try {
      const result = await apiFetch<{ versions: VersionSummary[] }>(base);
      setVersions(result.versions);
    } catch (caught) {
      setError(toMessage(caught));
    }
  }, [base, toMessage]);

  // Chargement initial (les actions rechargent ensuite via `load`).
  useEffect(() => {
    let stopped = false;
    apiFetch<{ versions: VersionSummary[] }>(base)
      .then((result) => {
        if (!stopped) setVersions(result.versions);
      })
      .catch((caught: unknown) => {
        if (!stopped) setError(toMessage(caught));
      });
    return () => {
      stopped = true;
    };
  }, [base, toMessage]);

  async function run(key: string, action: () => Promise<void>) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (caught) {
      setError(
        caught instanceof ApiClientError && caught.status === 409
          ? caught.message
          : toMessage(caught),
      );
    } finally {
      setBusy(null);
    }
  }

  function create(event: FormEvent) {
    event.preventDefault();
    const value = name.replace(/\s+/g, ' ').trim();
    if (!value) return;
    void run('create', async () => {
      // Une version copie le document enregistré : enregistrer d'abord.
      if (!(await flush())) return;
      await apiFetch(base, { method: 'POST', json: { name: value } });
      setName('');
      setNotice(t('created', { name: value }));
      await load();
    });
  }

  function restore(version: VersionSummary) {
    void run(version.id, async () => {
      if (!(await flush())) return;
      // Révision enregistrée la plus récente (les autres participants
      // modifient peut-être aussi) ; l'état courant est sauvegardé par l'API
      // dans une version automatique avant le remplacement.
      const current = await apiFetch<StrategyDetail>(`/api/v1/strategies/${strategyId}`);
      await apiFetch<StrategyDetail>(`${base}/${version.id}/restore`, {
        method: 'POST',
        json: { revision: current.revision },
      });
      setConfirm(null);
      setNotice(t('restored', { number: version.number }));
      // Nouvelle époque collaborative : tous les participants rechargent.
      onRestored();
    });
  }

  function remove(version: VersionSummary) {
    void run(version.id, async () => {
      await apiFetch(`${base}/${version.id}`, { method: 'DELETE' });
      setConfirm(null);
      await load();
    });
  }

  function showComparison(version: VersionSummary) {
    if (comparison?.id === version.id) {
      setComparison(null);
      return;
    }
    void run(version.id, async () => {
      const detail = await apiFetch<{ document: unknown }>(`${base}/${version.id}`);
      const parsed = boardDocumentSchema.safeParse(detail.document);
      if (!parsed.success) throw new Error('Version illisible');
      setComparison(compare(version.id, parsed.data, api.getState().document));
    });
  }

  const full = (versions?.length ?? 0) >= MAX_STRATEGY_VERSIONS;

  return (
    <div className="grid gap-4">
      {canEdit ? (
        <form onSubmit={create} className="grid gap-1.5" noValidate>
          <Label htmlFor={nameId}>{t('name')}</Label>
          <div className="flex gap-2">
            <Input
              id={nameId}
              value={name}
              maxLength={80}
              placeholder={t('namePlaceholder')}
              onChange={(event) => setName(event.target.value)}
            />
            <Button
              type="submit"
              variant="primary"
              loading={busy === 'create'}
              disabled={!name.trim() || full}
            >
              <History aria-hidden />
              {t('create')}
            </Button>
          </div>
          <p className="text-xs text-fg-2">
            {full
              ? t('limit', { max: MAX_STRATEGY_VERSIONS })
              : t('hint', { count: versions?.length ?? 0, max: MAX_STRATEGY_VERSIONS })}
          </p>
        </form>
      ) : null}
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
      {notice ? (
        <Callout tone="success" role="status">
          {notice}
        </Callout>
      ) : null}
      {versions === null ? (
        <p className="text-sm text-fg-2">{tc('loading')}</p>
      ) : versions.length === 0 ? (
        <p className="text-sm text-fg-2">{t('empty')}</p>
      ) : (
        <ol aria-label={t('list')} className="grid max-h-[50dvh] gap-2 overflow-y-auto pr-1">
          {versions.map((version) => {
            const pending = confirm?.id === version.id ? confirm.action : null;
            return (
              <li key={version.id} className="rounded-md border border-line bg-bg-2 p-3">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-mono text-xs text-accent">v{version.number}</span>
                  <span className="font-medium text-fg">
                    {version.automatic ? t('automaticName', { name: version.name }) : version.name}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-fg-2">
                  {format.dateTime(new Date(version.createdAt), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                  {version.createdBy ? ` · ${version.createdBy.name}` : ''}
                  {` · ${version.title}`}
                </p>
                {comparison?.id === version.id ? (
                  <dl className="mt-2 grid grid-cols-[auto_auto_auto] gap-x-4 gap-y-0.5 text-xs">
                    <dt className="text-fg-3" />
                    <dd className="text-fg-3">{t('thisVersion')}</dd>
                    <dd className="text-fg-3">{t('current')}</dd>
                    {comparison.rows.map((row) => (
                      <div key={row.key} className="contents">
                        <dt className="text-fg-2">{t(`compare.${row.key}`)}</dt>
                        <dd className="font-mono text-fg">{row.version}</dd>
                        <dd
                          className={
                            row.version === row.current
                              ? 'font-mono text-fg'
                              : 'font-mono text-accent'
                          }
                        >
                          {row.current}
                        </dd>
                      </div>
                    ))}
                    <p className="col-span-3 mt-1 text-fg-2">
                      {comparison.identical ? t('identical') : t('different')}
                    </p>
                  </dl>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-pressed={comparison?.id === version.id}
                    onClick={() => showComparison(version)}
                  >
                    <GitCompareArrows aria-hidden />
                    {t('compareAction')}
                  </Button>
                  {canEdit ? (
                    pending ? (
                      <>
                        <Button
                          size="sm"
                          variant={pending === 'delete' ? 'danger' : 'primary'}
                          loading={busy === version.id}
                          onClick={() =>
                            pending === 'delete' ? remove(version) : restore(version)
                          }
                        >
                          {pending === 'delete' ? t('confirmDelete') : t('confirmRestore')}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                          {tc('cancel')}
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setConfirm({ id: version.id, action: 'restore' })}
                        >
                          <RotateCcw aria-hidden />
                          {t('restore')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${t('delete')} v${version.number}`}
                          onClick={() => setConfirm({ id: version.id, action: 'delete' })}
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      </>
                    )
                  ) : null}
                </div>
                {pending === 'restore' ? (
                  <p className="mt-1.5 text-xs text-fg-2">{t('restoreHint')}</p>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
