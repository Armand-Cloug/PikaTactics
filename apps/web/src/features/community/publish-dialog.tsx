'use client';

import {
  Button,
  Callout,
  Dialog,
  DialogContent,
  Field,
  Input,
  NativeSelect,
  Textarea,
} from '@pika-tactics/ui';
import { Globe, Link2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link } from '@/i18n/navigation';
import { ApiClientError, apiFetch } from '@/lib/api-client';
import type {
  PublicationKind,
  PublicationSummary,
  PublicationVisibility,
  ShareLink,
} from '@/lib/api-types';
import { CopyLinkField } from './copy-link-field';

/**
 * Publier une ressource dans le Community Hub : instantané figé, visibilité
 * (lien privé ou catalogue public), langue, résumé, confirmation explicite
 * que tout le contenu devient lisible. Les droits sont vérifiés par l'API.
 */
export function PublishButton({
  kind,
  sourceId,
  defaultTitle,
  defaultTags = [],
  size = 'sm',
  variant = 'outline',
  className,
  compact = false,
}: {
  kind: PublicationKind;
  sourceId: string;
  defaultTitle: string;
  defaultTags?: string[];
  size?: 'sm' | 'md';
  variant?: 'outline' | 'ghost';
  className?: string;
  /** Icône seule (cartes de bibliothèque), nom accessible conservé. */
  compact?: boolean;
}) {
  const t = useTranslations('community.publish');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size={size}
        variant={variant}
        className={className}
        aria-label={compact ? t('button') : undefined}
        title={compact ? t('button') : undefined}
        onClick={() => setOpen(true)}
      >
        <Globe aria-hidden />
        {compact ? null : t('button')}
      </Button>
      {open ? (
        <PublishDialog
          kind={kind}
          sourceId={sourceId}
          defaultTitle={defaultTitle}
          defaultTags={defaultTags}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function PublishDialog({
  kind,
  sourceId,
  defaultTitle,
  defaultTags,
  onClose,
}: {
  kind: PublicationKind;
  sourceId: string;
  defaultTitle: string;
  defaultTags: string[];
  onClose: () => void;
}) {
  const t = useTranslations('community.publish');
  const tk = useTranslations('community.kind');
  const tc = useTranslations('common');
  const locale = useLocale();
  const toMessage = useErrorMessage();
  const [visibility, setVisibility] = useState<PublicationVisibility>('LINK');
  const [title, setTitle] = useState(defaultTitle.slice(0, 80));
  const [summary, setSummary] = useState('');
  const [language, setLanguage] = useState(locale === 'en' ? 'en' : 'fr');
  const [allowComments, setAllowComments] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<string[]>([]);
  const [result, setResult] = useState<{
    publication: PublicationSummary;
    shareLink: ShareLink | null;
  } | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setExisting(null);
    setDrafts([]);
    startTransition(async () => {
      try {
        setResult(
          await apiFetch('/api/v1/community/publications', {
            method: 'POST',
            json: {
              kind,
              sourceId,
              visibility,
              title: title.trim(),
              summary: summary.trim() || null,
              tags: defaultTags,
              language,
              allowComments,
              confirm: true,
            },
          }),
        );
      } catch (caught) {
        const details = caught instanceof ApiClientError ? caught.payload?.details : undefined;
        const record =
          details && typeof details === 'object' ? (details as Record<string, unknown>) : {};
        if (typeof record.publicationId === 'string') {
          setExisting(record.publicationId);
          return;
        }
        if (Array.isArray(record.drafts)) {
          setDrafts(record.drafts.filter((item): item is string => typeof item === 'string'));
          setError(t('drafts'));
          return;
        }
        if (caught instanceof ApiClientError && caught.status === 409) {
          setError(t(kind === 'QUIZ' ? 'quizDraft' : 'teamDraft'));
          return;
        }
        if (caught instanceof ApiClientError && caught.status === 403) {
          setError(t('forbidden'));
          return;
        }
        setError(toMessage(caught));
      }
    });
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        title={t('title', { kind: tk(kind) })}
        description={t('description')}
        closeLabel={tc('close')}
      >
        {result ? (
          <div className="grid gap-4">
            <Callout tone="success">{t('done')}</Callout>
            {result.shareLink ? (
              <CopyLinkField url={result.shareLink.url} hint={t('linkOnce')} />
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>
                {tc('close')}
              </Button>
              <Button asChild variant="primary">
                <Link href={`/community/p/${result.publication.id}`}>{t('open')}</Link>
              </Button>
            </div>
          </div>
        ) : existing ? (
          <div className="grid gap-4">
            <Callout tone="info">{t('already')}</Callout>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>
                {tc('close')}
              </Button>
              <Button asChild variant="primary">
                <Link href={`/community/p/${existing}`}>{t('open')}</Link>
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="grid gap-4" noValidate>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium text-fg">{t('visibility')}</legend>
              {(['LINK', 'PUBLIC'] as const).map((value) => (
                <label
                  key={value}
                  className="flex cursor-pointer items-start gap-3 rounded-md border border-line p-3 has-[:checked]:border-accent has-[:checked]:bg-accent/10"
                >
                  <input
                    type="radio"
                    name="visibility"
                    value={value}
                    checked={visibility === value}
                    onChange={() => setVisibility(value)}
                    className="mt-1 accent-[var(--color-accent)]"
                  />
                  <span className="grid gap-0.5">
                    <span className="flex items-center gap-1.5 text-sm font-medium text-fg">
                      {value === 'LINK' ? (
                        <Link2 aria-hidden className="size-4" />
                      ) : (
                        <Globe aria-hidden className="size-4" />
                      )}
                      {t(`visibilities.${value}.label`)}
                    </span>
                    <span className="text-xs text-fg-2">{t(`visibilities.${value}.hint`)}</span>
                  </span>
                </label>
              ))}
            </fieldset>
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
            <Field label={t('summary')} hint={t('summaryHint')}>
              {(props) => (
                <Textarea
                  {...props}
                  rows={3}
                  value={summary}
                  maxLength={500}
                  onChange={(event) => setSummary(event.target.value)}
                />
              )}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('language')}>
                {(props) => (
                  <NativeSelect
                    {...props}
                    value={language}
                    onChange={(event) => setLanguage(event.target.value)}
                  >
                    <option value="fr">Français</option>
                    <option value="en">English</option>
                  </NativeSelect>
                )}
              </Field>
              <label className="flex items-center gap-2 self-end pb-2 text-sm text-fg">
                <input
                  type="checkbox"
                  checked={allowComments}
                  onChange={(event) => setAllowComments(event.target.checked)}
                  className="size-4 accent-[var(--color-accent)]"
                />
                {t('allowComments')}
              </label>
            </div>
            <Callout tone="warning">{t(`warning.${kind}`)}</Callout>
            <label className="flex items-start gap-2 text-sm text-fg">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                className="mt-0.5 size-4 accent-[var(--color-accent)]"
              />
              {t('confirm')}
            </label>
            {error ? (
              <Callout tone="danger" role="alert">
                {error}
                {drafts.length > 0 ? (
                  <ul className="mt-1 list-inside list-disc">
                    {drafts.map((draft) => (
                      <li key={draft}>{draft}</li>
                    ))}
                  </ul>
                ) : null}
              </Callout>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                {tc('cancel')}
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={pending}
                disabled={!confirmed || title.trim().length < 2}
              >
                {t('submit')}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
