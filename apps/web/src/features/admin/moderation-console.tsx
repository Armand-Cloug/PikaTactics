'use client';

import {
  Badge,
  Button,
  Callout,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  NativeSelect,
  Stat,
  Textarea,
} from '@pika-tactics/ui';
import { EyeOff, RotateCcw, ShieldCheck, Trash2, X } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type {
  HiddenPublication,
  ModerationReport,
  ModerationSummary,
  ReportStatus,
  ReportTargetType,
} from '@/lib/api-types';

type ReportPage = { reports: ModerationReport[]; total: number; page: number; pageSize: number };
type Pending =
  | { action: 'hidePublication' | 'deletePublication'; id: string; title: string }
  | { action: 'hideComment'; id: string; title: string }
  | { action: 'resetRatings'; id: string; title: string }
  | { action: 'resolve' | 'dismiss'; id: string; title: string };

/**
 * Modération du Community Hub : file des signalements (cibles les plus
 * signalées d'abord), masquage motivé, rétablissement, suppression,
 * annulation des notes d'un compte. Chaque action est journalisée par l'API.
 */
export function ModerationConsole({
  summary,
  initialReports,
  hidden,
  canModerateContent,
}: {
  summary: ModerationSummary;
  initialReports: ReportPage;
  hidden: HiddenPublication[];
  canModerateContent: boolean;
}) {
  const t = useTranslations('moderation');
  const tc = useTranslations('common');
  const format = useFormatter();
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [status, setStatus] = useState<ReportStatus>('OPEN');
  const [targetType, setTargetType] = useState<ReportTargetType | ''>('');
  const [reports, setReports] = useState(initialReports);
  const [dialog, setDialog] = useState<Pending | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function load(nextStatus = status, nextType = targetType, page = 1) {
    startTransition(async () => {
      try {
        const params = new URLSearchParams({ status: nextStatus, page: String(page) });
        if (nextType) params.set('targetType', nextType);
        setReports(await apiFetch<ReportPage>(`/api/v1/admin/moderation/reports?${params}`));
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  function confirm() {
    if (!dialog) return;
    const current = dialog;
    setError(null);
    startTransition(async () => {
      try {
        const base = '/api/v1/admin/moderation';
        const json = { reason: reason.trim() };
        switch (current.action) {
          case 'hidePublication':
            await apiFetch(`${base}/publications/${current.id}/hide`, { method: 'POST', json });
            break;
          case 'deletePublication':
            await apiFetch(`${base}/publications/${current.id}`, { method: 'DELETE', json });
            break;
          case 'hideComment':
            await apiFetch(`${base}/comments/${current.id}/hide`, { method: 'POST', json });
            break;
          case 'resetRatings':
            await apiFetch(`${base}/users/${current.id}/ratings`, { method: 'DELETE' });
            break;
          case 'resolve':
          case 'dismiss':
            await apiFetch(`${base}/reports/${current.id}/resolve`, {
              method: 'POST',
              json: {
                outcome: current.action === 'resolve' ? 'RESOLVED' : 'DISMISSED',
                note: reason.trim() || null,
              },
            });
            break;
        }
        setDialog(null);
        setReason('');
        load();
        router.refresh();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  const restore = (kind: 'publications' | 'comments', id: string) =>
    startTransition(async () => {
      try {
        await apiFetch(`/api/v1/admin/moderation/${kind}/${id}/restore`, { method: 'POST' });
        load();
        router.refresh();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });

  const needsReason =
    dialog?.action === 'hidePublication' ||
    dialog?.action === 'deletePublication' ||
    dialog?.action === 'hideComment';
  const pages = Math.max(1, Math.ceil(reports.total / reports.pageSize));

  return (
    <div className="grid gap-6">
      <div className="grid gap-3 sm:grid-cols-5">
        <Stat label={t('open.PUBLICATION')} value={summary.open.PUBLICATION} />
        <Stat label={t('open.COMMENT')} value={summary.open.COMMENT} />
        <Stat label={t('open.USER')} value={summary.open.USER} />
        <Stat label={t('hiddenPublications')} value={summary.hiddenPublications} />
        <Stat label={t('hiddenComments')} value={summary.hiddenComments} />
      </div>
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}

      <section aria-labelledby="reports-title" className="grid gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <h2
            id="reports-title"
            className="mr-auto font-display text-2xl font-bold uppercase tracking-wide"
          >
            {t('reports')}
          </h2>
          <label className="grid gap-1 text-xs text-fg-2">
            {t('status')}
            <NativeSelect
              value={status}
              className="h-9"
              onChange={(event) => {
                const next = event.target.value as ReportStatus;
                setStatus(next);
                load(next, targetType);
              }}
            >
              {(['OPEN', 'RESOLVED', 'DISMISSED'] as const).map((value) => (
                <option key={value} value={value}>
                  {t(`statuses.${value}`)}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="grid gap-1 text-xs text-fg-2">
            {t('target')}
            <NativeSelect
              value={targetType}
              className="h-9"
              onChange={(event) => {
                const next = event.target.value as ReportTargetType | '';
                setTargetType(next);
                load(status, next);
              }}
            >
              <option value="">{t('allTargets')}</option>
              {(['PUBLICATION', 'COMMENT', 'USER'] as const).map((value) => (
                <option key={value} value={value}>
                  {t(`targets.${value}`)}
                </option>
              ))}
            </NativeSelect>
          </label>
        </div>
        {reports.reports.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck aria-hidden />}
            title={t('emptyTitle')}
            description={t('emptyText')}
          />
        ) : (
          <ul className="grid gap-3" aria-busy={pending}>
            {reports.reports.map(({ publication, comment, user, ...report }) => (
              <li
                key={report.id}
                className="grid gap-2 rounded-md border border-line bg-bg-2 p-4 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="danger">{t(`reasons.${report.reason}`)}</Badge>
                  <Badge>{t(`targets.${report.targetType}`)}</Badge>
                  {report.openOnTarget > 1 ? (
                    <Badge tone="accent">{t('onTarget', { count: report.openOnTarget })}</Badge>
                  ) : null}
                  <span className="text-xs text-fg-3">
                    {format.dateTime(new Date(report.createdAt), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                    {report.reporter ? ` · ${t('by', { name: report.reporter.name })}` : ''}
                  </span>
                </div>
                {report.details ? (
                  <p className="whitespace-pre-line text-fg-2">« {report.details} »</p>
                ) : null}
                {publication ? (
                  <p>
                    <Link
                      href={`/community/p/${publication.id}`}
                      className="font-medium text-accent hover:underline"
                    >
                      {publication.title}
                    </Link>{' '}
                    <span className="text-xs text-fg-3">
                      {[
                        publication.author?.name,
                        publication.team?.name,
                        t(`visibility.${publication.visibility}`),
                        publication.status === 'HIDDEN' ? t('isHidden') : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </p>
                ) : null}
                {comment ? (
                  <blockquote className="border-l-2 border-line pl-3 text-fg">
                    <p className="whitespace-pre-line">{comment.body}</p>
                    <footer className="mt-1 text-xs text-fg-3">
                      {comment.author?.name ?? '—'} ·{' '}
                      <Link
                        href={`/community/p/${comment.publicationId}`}
                        className="text-accent hover:underline"
                      >
                        {comment.publicationTitle}
                      </Link>
                      {comment.status === 'HIDDEN' ? ` · ${t('isHidden')}` : ''}
                    </footer>
                  </blockquote>
                ) : null}
                {user ? (
                  <p>
                    <Link
                      href={`/community/authors/${user.id}`}
                      className="font-medium text-accent hover:underline"
                    >
                      {user.name}
                    </Link>
                    {user.banned ? (
                      <Badge tone="danger" className="ml-2">
                        {t('banned')}
                      </Badge>
                    ) : null}
                  </p>
                ) : null}
                {report.resolution ? (
                  <p className="text-xs text-fg-3">
                    {t('resolvedBy', {
                      name: report.resolution.by?.name ?? '—',
                      date: report.resolution.at
                        ? format.dateTime(new Date(report.resolution.at), { dateStyle: 'medium' })
                        : '—',
                    })}
                    {report.resolution.note ? ` · « ${report.resolution.note} »` : ''}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2 border-t border-line pt-2">
                    {canModerateContent && publication && publication.status === 'ACTIVE' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setDialog({
                            action: 'hidePublication',
                            id: publication.id,
                            title: publication.title,
                          })
                        }
                      >
                        <EyeOff aria-hidden />
                        {t('hidePublication')}
                      </Button>
                    ) : null}
                    {canModerateContent && comment && comment.status === 'VISIBLE' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setDialog({
                            action: 'hideComment',
                            id: comment.id,
                            title: comment.publicationTitle,
                          })
                        }
                      >
                        <EyeOff aria-hidden />
                        {t('hideComment')}
                      </Button>
                    ) : null}
                    {canModerateContent && user ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setDialog({
                            action: 'resetRatings',
                            id: user.id,
                            title: user.name,
                          })
                        }
                      >
                        <RotateCcw aria-hidden />
                        {t('resetRatings')}
                      </Button>
                    ) : null}
                    {user ? (
                      <Button size="sm" variant="ghost" asChild>
                        <Link href={`/admin/users?q=${encodeURIComponent(user.name)}`}>
                          {t('openUser')}
                        </Link>
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setDialog({
                          action: 'resolve',
                          id: report.id,
                          title: t(`targets.${report.targetType}`),
                        })
                      }
                    >
                      {t('resolve')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setDialog({
                          action: 'dismiss',
                          id: report.id,
                          title: t(`targets.${report.targetType}`),
                        })
                      }
                    >
                      <X aria-hidden />
                      {t('dismiss')}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {pages > 1 ? (
          <div className="flex items-center justify-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={reports.page <= 1 || pending}
              onClick={() => load(status, targetType, reports.page - 1)}
            >
              {t('previous')}
            </Button>
            <span className="font-mono text-sm text-fg-2">
              {reports.page} / {pages}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={reports.page >= pages || pending}
              onClick={() => load(status, targetType, reports.page + 1)}
            >
              {t('next')}
            </Button>
          </div>
        ) : null}
      </section>

      {canModerateContent ? (
        <section aria-labelledby="hidden-title" className="grid gap-3">
          <h2 id="hidden-title" className="font-display text-2xl font-bold uppercase tracking-wide">
            {t('hiddenTitle')}
          </h2>
          {hidden.length === 0 ? (
            <p className="text-sm text-fg-2">{t('hiddenEmpty')}</p>
          ) : (
            <ul className="grid gap-2">
              {hidden.map((publication) => (
                <li
                  key={publication.id}
                  className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-bg-2 px-3 py-2 text-sm"
                >
                  <span className="min-w-0 flex-1">
                    <Link
                      href={`/community/p/${publication.id}`}
                      className="font-medium text-accent hover:underline"
                    >
                      {publication.title}
                    </Link>
                    <span className="block text-xs text-fg-3">
                      {publication.hiddenReason}
                      {publication.hiddenBy
                        ? ` · ${t('by', { name: publication.hiddenBy.name })}`
                        : ''}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => restore('publications', publication.id)}
                  >
                    <RotateCcw aria-hidden />
                    {t('restore')}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() =>
                      setDialog({
                        action: 'deletePublication',
                        id: publication.id,
                        title: publication.title,
                      })
                    }
                  >
                    <Trash2 aria-hidden />
                    {tc('delete')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent
          title={dialog ? t(`dialogs.${dialog.action}.title`) : ''}
          description={
            dialog ? t(`dialogs.${dialog.action}.description`, { title: dialog.title }) : undefined
          }
          closeLabel={tc('close')}
        >
          <div className="grid gap-4">
            {dialog?.action !== 'resetRatings' ? (
              <Field
                label={needsReason ? t('reason') : t('note')}
                hint={needsReason ? t('reasonHint') : undefined}
              >
                {(props) => (
                  <Textarea
                    {...props}
                    rows={3}
                    maxLength={needsReason ? 300 : 500}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                )}
              </Field>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDialog(null)}>
                {tc('cancel')}
              </Button>
              <Button
                variant={dialog?.action === 'deletePublication' ? 'danger' : 'primary'}
                loading={pending}
                disabled={needsReason && reason.trim().length < 3}
                onClick={confirm}
              >
                {tc('confirm')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
