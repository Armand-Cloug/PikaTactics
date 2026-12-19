'use client';

import {
  Button,
  Callout,
  Dialog,
  DialogContent,
  Field,
  Input,
  Panel,
  PanelBody,
  PanelHeader,
  Textarea,
} from '@pika-tactics/ui';
import { Globe, Link2, RefreshCw, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { ApiClientError, apiFetch } from '@/lib/api-client';
import type { PublicationDetail, ShareLink } from '@/lib/api-types';
import { CopyLinkField } from './copy-link-field';

/**
 * Gestion d'une publication (auteur, encadrement de l'équipe éditrice) :
 * visibilité, lien de partage, mise à jour depuis la source, retrait.
 */
export function PublicationManage({ publication }: { publication: PublicationDetail }) {
  const t = useTranslations('community.manage');
  const tc = useTranslations('common');
  const format = useFormatter();
  const router = useRouter();
  const toMessage = useErrorMessage();
  const manage = publication.manage;
  const [link, setLink] = useState<ShareLink | null>(null);
  const [title, setTitle] = useState(publication.title);
  const [summary, setSummary] = useState(publication.summary ?? '');
  const [allowComments, setAllowComments] = useState(publication.allowComments);
  const [dialog, setDialog] = useState<'refresh' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const base = `/api/v1/community/publications/${publication.id}`;
  const hidden = publication.status === 'HIDDEN';
  if (!manage || !publication.viewer.canManage) return null;

  function run(action: () => Promise<void>) {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      try {
        await action();
      } catch (caught) {
        if (caught instanceof ApiClientError && caught.status === 409 && hidden)
          setError(t('lockedHidden'));
        else setError(toMessage(caught));
      }
    });
  }

  const patch = (json: object) =>
    run(async () => {
      const result = await apiFetch<{ shareLink?: ShareLink | null }>(base, {
        method: 'PATCH',
        json,
      });
      if (result.shareLink) setLink(result.shareLink);
      setSaved(true);
      router.refresh();
    });

  return (
    <Panel>
      <PanelHeader title={t('title')} />
      <PanelBody className="grid gap-4 text-sm">
        {hidden ? (
          <Callout tone="danger">
            {t('hidden', {
              date: manage.hiddenAt
                ? format.dateTime(new Date(manage.hiddenAt), { dateStyle: 'medium' })
                : '—',
            })}
            {manage.hiddenReason ? (
              <span className="mt-1 block">« {manage.hiddenReason} »</span>
            ) : null}
          </Callout>
        ) : null}
        <p className="text-xs text-fg-3">
          {t('meta', {
            version: publication.contentVersion,
            size: format.number(manage.snapshotBytes / 1024, { maximumFractionDigits: 0 }),
          })}
          {manage.openReportCount > 0
            ? ` · ${t('reports', { count: manage.openReportCount })}`
            : ''}
        </p>

        <div className="grid gap-2">
          <p className="font-medium text-fg">{t('visibility')}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={publication.visibility === 'LINK' ? 'primary' : 'outline'}
              aria-pressed={publication.visibility === 'LINK'}
              disabled={pending || hidden || publication.visibility === 'LINK'}
              onClick={() => patch({ visibility: 'LINK' })}
            >
              <Link2 aria-hidden />
              {t('toLink')}
            </Button>
            <Button
              size="sm"
              variant={publication.visibility === 'PUBLIC' ? 'primary' : 'outline'}
              aria-pressed={publication.visibility === 'PUBLIC'}
              disabled={pending || hidden || publication.visibility === 'PUBLIC'}
              onClick={() => patch({ visibility: 'PUBLIC' })}
            >
              <Globe aria-hidden />
              {t('toPublic')}
            </Button>
          </div>
          {publication.visibility === 'LINK' ? (
            <div className="grid gap-2">
              {link ? <CopyLinkField url={link.url} hint={t('linkOnce')} /> : null}
              <Button
                size="sm"
                variant="ghost"
                className="justify-self-start"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    setLink(await apiFetch<ShareLink>(`${base}/share-link`, { method: 'POST' }));
                  })
                }
              >
                {t('regenerate')}
              </Button>
              <p className="text-xs text-fg-3">{t('regenerateHint')}</p>
            </div>
          ) : null}
        </div>

        <div className="grid gap-3 border-t border-line pt-3">
          <Field label={t('titleLabel')}>
            {(props) => (
              <Input
                {...props}
                value={title}
                maxLength={80}
                onChange={(event) => setTitle(event.target.value)}
              />
            )}
          </Field>
          <Field label={t('summary')}>
            {(props) => (
              <Textarea
                {...props}
                rows={3}
                maxLength={500}
                value={summary}
                onChange={(event) => setSummary(event.target.value)}
              />
            )}
          </Field>
          <label className="flex items-center gap-2 text-fg">
            <input
              type="checkbox"
              checked={allowComments}
              onChange={(event) => setAllowComments(event.target.checked)}
              className="size-4 accent-[var(--color-accent)]"
            />
            {t('allowComments')}
          </label>
          <Button
            size="sm"
            variant="secondary"
            className="justify-self-start"
            loading={pending}
            disabled={title.trim().length < 2}
            onClick={() =>
              patch({ title: title.trim(), summary: summary.trim() || null, allowComments })
            }
          >
            {tc('save')}
          </Button>
        </div>

        <div className="grid gap-2 border-t border-line pt-3">
          {manage.source ? (
            <p className="text-xs text-fg-2">
              {manage.source.updatedAfter
                ? t('sourceUpdated', { title: manage.source.title })
                : t('sourceSame', { title: manage.source.title })}
            </p>
          ) : (
            <p className="text-xs text-fg-3">{t('sourceDeleted')}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {manage.source ? (
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => setDialog('refresh')}
              >
                <RefreshCw aria-hidden />
                {t('refresh')}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="danger"
              disabled={pending}
              onClick={() => setDialog('delete')}
            >
              <Trash2 aria-hidden />
              {t('unpublish')}
            </Button>
          </div>
        </div>

        {saved ? <Callout tone="success">{tc('saved')}</Callout> : null}
        {error ? (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        ) : null}
      </PanelBody>

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent
          title={dialog === 'delete' ? t('unpublish') : t('refresh')}
          description={dialog === 'delete' ? t('confirmUnpublish') : t('confirmRefresh')}
          closeLabel={tc('close')}
        >
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDialog(null)}>
              {tc('cancel')}
            </Button>
            <Button
              variant={dialog === 'delete' ? 'danger' : 'primary'}
              loading={pending}
              onClick={() =>
                run(async () => {
                  if (dialog === 'delete') {
                    await apiFetch(base, { method: 'DELETE' });
                    setDialog(null);
                    router.push('/community/mine');
                  } else {
                    await apiFetch(`${base}/refresh`, { method: 'POST', json: { confirm: true } });
                    setDialog(null);
                    router.refresh();
                  }
                })
              }
            >
              {tc('confirm')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
