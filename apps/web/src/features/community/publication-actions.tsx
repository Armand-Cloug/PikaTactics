'use client';

import {
  Button,
  Callout,
  Dialog,
  DialogContent,
  Field,
  Input,
  NativeSelect,
  cn,
} from '@pika-tactics/ui';
import { Copy, Heart, Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { ApiClientError, apiFetch } from '@/lib/api-client';
import type { PublicationDetail } from '@/lib/api-types';
import { RatingLabel } from './publication-card';
import { ReportButton } from './report-dialog';

export interface DuplicateSpace {
  key: string;
  label: string | null;
  target: { kind: 'personal' } | { kind: 'team'; slug: string };
}

/** Notes, favori, duplication et signalement d'une publication. */
export function PublicationActions({
  publication,
  token,
  spaces,
}: {
  publication: PublicationDetail;
  token?: string;
  spaces: DuplicateSpace[];
}) {
  const t = useTranslations('community.actions');
  const toMessage = useErrorMessage();
  const [stats, setStats] = useState(publication.stats);
  const [rating, setRating] = useState(publication.viewer.rating);
  const [favorite, setFavorite] = useState(publication.favorite);
  const [error, setError] = useState<string | null>(null);
  const [duplicating, setDuplicating] = useState(false);
  const [pending, startTransition] = useTransition();
  const query = token ? `?k=${encodeURIComponent(token)}` : '';
  const base = `/api/v1/community/publications/${publication.id}`;
  const { viewer } = publication;

  function run(action: () => Promise<void>) {
    setError(null);
    startTransition(async () => {
      try {
        await action();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  const rate = (value: number | null) =>
    run(async () => {
      const result = await apiFetch<{
        rating: number | null;
        ratingCount: number;
        ratingAverage: number | null;
      }>(
        `${base}/rating${query}`,
        value === null ? { method: 'DELETE' } : { method: 'PUT', json: { value } },
      );
      setRating(result.rating);
      setStats((current) => ({
        ...current,
        ratingCount: result.ratingCount,
        ratingAverage: result.ratingAverage,
      }));
    });

  const toggleFavorite = () =>
    run(async () => {
      const result = await apiFetch<{ favorite: boolean; favoriteCount: number }>(
        `${base}/favorite${query}`,
        {
          method: favorite ? 'DELETE' : 'PUT',
        },
      );
      setFavorite(result.favorite);
      setStats((current) => ({ ...current, favoriteCount: result.favoriteCount }));
    });

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <RatingLabel average={stats.ratingAverage} count={stats.ratingCount} />
        <span className="text-fg-2">{t('favorites', { count: stats.favoriteCount })}</span>
        <span className="text-fg-2">{t('copies', { count: stats.copyCount })}</span>
      </div>

      {viewer.authenticated ? (
        viewer.ratingBlocked ? (
          <p className="text-xs text-fg-3">{t(`ratingBlocked.${viewer.ratingBlocked}`)}</p>
        ) : (
          <div className="grid gap-1">
            <div role="radiogroup" aria-label={t('rate')} className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={rating === value}
                  aria-label={t('stars', { count: value })}
                  disabled={pending}
                  onClick={() => rate(value)}
                  className="rounded-sm p-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <Star
                    aria-hidden
                    className={cn(
                      'size-6',
                      rating !== null && value <= rating ? 'fill-accent text-accent' : 'text-fg-3',
                    )}
                  />
                </button>
              ))}
              {rating !== null ? (
                <Button size="sm" variant="ghost" onClick={() => rate(null)} disabled={pending}>
                  {t('unrate')}
                </Button>
              ) : null}
            </div>
            <p className="text-xs text-fg-3">{t('rateHint')}</p>
          </div>
        )
      ) : (
        <p className="text-sm text-fg-2">
          <Link href="/login" className="text-accent hover:underline">
            {t('signIn')}
          </Link>{' '}
          {t('signInHint')}
        </p>
      )}

      {viewer.authenticated ? (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            aria-pressed={favorite}
            onClick={toggleFavorite}
            disabled={pending}
          >
            <Heart aria-hidden className={favorite ? 'fill-accent text-accent' : ''} />
            {favorite ? t('unfavorite') : t('favorite')}
          </Button>
          <Button size="sm" variant="primary" onClick={() => setDuplicating(true)}>
            <Copy aria-hidden />
            {t('duplicate')}
          </Button>
          {!viewer.canManage ? (
            <ReportButton target={{ type: 'PUBLICATION', id: publication.id }} token={token} />
          ) : null}
        </div>
      ) : null}

      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}

      {duplicating ? (
        <DuplicateDialog
          publication={publication}
          token={token}
          spaces={spaces}
          onClose={() => setDuplicating(false)}
        />
      ) : null}
    </div>
  );
}

function DuplicateDialog({
  publication,
  token,
  spaces,
  onClose,
}: {
  publication: PublicationDetail;
  token?: string;
  spaces: DuplicateSpace[];
  onClose: () => void;
}) {
  const t = useTranslations('community.duplicate');
  const tc = useTranslations('common');
  const router = useRouter();
  const toMessage = useErrorMessage();
  const allowed = spaces.filter(
    (space) => publication.kind !== 'EXERCISE' || space.target.kind === 'team',
  );
  const [key, setKey] = useState(allowed[0]?.key ?? '');
  const [title, setTitle] = useState(publication.title);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    const space = allowed.find((item) => item.key === key);
    if (!space) return;
    setError(null);
    startTransition(async () => {
      try {
        const copy = await apiFetch<{ path: string }>(
          `/api/v1/community/publications/${publication.id}/duplicate${token ? `?k=${encodeURIComponent(token)}` : ''}`,
          { method: 'POST', json: { target: space.target, title: title.trim() } },
        );
        onClose();
        router.push(copy.path);
      } catch (caught) {
        const details = caught instanceof ApiClientError ? caught.payload?.details : undefined;
        if (details && typeof details === 'object' && 'maps' in details) setError(t('mapMissing'));
        else if (caught instanceof ApiClientError && caught.status === 403)
          setError(t('forbidden'));
        else if (caught instanceof ApiClientError && caught.status === 409) setError(t('quota'));
        else setError(toMessage(caught));
      }
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent title={t('title')} description={t('description')} closeLabel={tc('close')}>
        {allowed.length === 0 ? (
          <Callout tone="info">{t('noSpace')}</Callout>
        ) : (
          <form onSubmit={submit} className="grid gap-4" noValidate>
            <Field label={t('space')}>
              {(props) => (
                <NativeSelect
                  {...props}
                  value={key}
                  onChange={(event) => setKey(event.target.value)}
                >
                  {allowed.map((space) => (
                    <option key={space.key} value={space.key}>
                      {space.label ?? t('personal')}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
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
            <p className="text-xs text-fg-3">{t('hint')}</p>
            {error ? (
              <Callout tone="danger" role="alert">
                {error}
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
                disabled={title.trim().length < 2}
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
