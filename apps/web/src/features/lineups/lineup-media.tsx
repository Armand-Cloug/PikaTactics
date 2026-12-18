'use client';

import {
  Badge,
  Button,
  Callout,
  Dialog,
  DialogContent,
  Input,
  NativeSelect,
} from '@pika-tactics/ui';
import { ArrowDown, ArrowUp, ImagePlus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState, useTransition, type ChangeEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { apiFetch } from '@/lib/api-client';
import type { LineupMedia, LineupMediaKind } from '@/lib/api-types';

const KINDS: readonly LineupMediaKind[] = ['POSITION', 'AIM', 'RESULT', 'OTHER'];
const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_MEDIA = 6;
const MAX_BYTES = 4 * 1024 * 1024;

/**
 * Captures d'une lineup : galerie (agrandissement) et, pour les éditeurs,
 * ajout, légende, type, ordre et suppression. Le serveur revérifie tout
 * (type réel, taille, métadonnées retirées).
 */
export function LineupMediaPanel({
  lineupId,
  media: initialMedia,
  canEdit,
}: {
  lineupId: string;
  media: LineupMedia[];
  canEdit: boolean;
}) {
  const t = useTranslations('lineups.media');
  const tc = useTranslations('common');
  const toMessage = useErrorMessage();
  const [media, setMedia] = useState(initialMedia);
  const [kind, setKind] = useState<LineupMediaKind>(initialMedia.length === 0 ? 'POSITION' : 'AIM');
  const [opened, setOpened] = useState<LineupMedia | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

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

  function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!ACCEPTED.includes(file.type)) {
      setError(t('badType'));
      return;
    }
    if (file.size > MAX_BYTES) {
      setError(t('tooLarge'));
      return;
    }
    run(async () => {
      const created = await apiFetch<LineupMedia>(
        `/api/v1/lineups/${lineupId}/media?kind=${kind}`,
        { method: 'POST', body: file, headers: { 'content-type': file.type } },
      );
      setMedia((current) => [...current, created]);
    });
  }

  function patch(
    item: LineupMedia,
    changes: { caption?: string | null; kind?: LineupMediaKind; position?: number },
  ) {
    run(async () => {
      const updated = await apiFetch<LineupMedia>(`/api/v1/lineups/${lineupId}/media/${item.id}`, {
        method: 'PATCH',
        json: changes,
      });
      setMedia((current) => {
        const rest = current.filter((row) => row.id !== item.id);
        const index = changes.position ?? current.findIndex((row) => row.id === item.id);
        rest.splice(index, 0, updated);
        return rest;
      });
    });
  }

  function remove(item: LineupMedia) {
    run(async () => {
      await apiFetch(`/api/v1/lineups/${lineupId}/media/${item.id}`, { method: 'DELETE' });
      setMedia((current) => current.filter((row) => row.id !== item.id));
      setConfirming(null);
    });
  }

  return (
    <section aria-labelledby="lineup-media-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="lineup-media-title" className="eyebrow">
          {t('title')} · {media.length}/{MAX_MEDIA}
        </h2>
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs text-fg-2">
              {t('kindLabel')}
              <NativeSelect
                value={kind}
                onChange={(event) => setKind(event.target.value as LineupMediaKind)}
                className="h-8 text-xs"
              >
                {KINDS.map((value) => (
                  <option key={value} value={value}>
                    {t(`kind.${value}`)}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPTED.join(',')}
              className="sr-only"
              aria-label={t('add')}
              onChange={upload}
              disabled={pending || media.length >= MAX_MEDIA}
            />
            <Button
              size="sm"
              variant="outline"
              loading={pending}
              disabled={media.length >= MAX_MEDIA}
              onClick={() => inputRef.current?.click()}
            >
              <ImagePlus aria-hidden />
              {t('add')}
            </Button>
          </div>
        ) : null}
      </div>
      {canEdit ? <p className="text-xs text-fg-3">{t('hint')}</p> : null}
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
      {media.length === 0 ? (
        <p className="text-sm text-fg-2">{t('empty')}</p>
      ) : (
        <ol className="grid gap-3 sm:grid-cols-2">
          {media.map((item, index) => (
            <li key={item.id} className="overflow-hidden rounded-md border border-line bg-bg-2">
              <button
                type="button"
                className="block aspect-video w-full bg-bg focus-visible:outline-2 focus-visible:outline-accent"
                onClick={() => setOpened(item)}
                aria-label={t('open', { index: index + 1 })}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.url}
                  alt=""
                  width={item.width}
                  height={item.height}
                  loading="lazy"
                  className="size-full object-contain"
                />
              </button>
              <div className="space-y-2 p-2.5">
                <div className="flex items-center gap-2">
                  <Badge tone="accent">{t(`kind.${item.kind}`)}</Badge>
                  <span className="min-w-0 flex-1 truncate text-sm text-fg-2">
                    {item.caption ?? ''}
                  </span>
                </div>
                {canEdit ? (
                  <div className="flex flex-wrap items-center gap-1">
                    <Input
                      defaultValue={item.caption ?? ''}
                      maxLength={120}
                      placeholder={t('captionPlaceholder')}
                      aria-label={t('caption')}
                      className="h-8 w-full basis-full text-xs"
                      onBlur={(event) => {
                        const value = event.target.value.trim();
                        if (value !== (item.caption ?? '')) patch(item, { caption: value || null });
                      }}
                    />
                    <NativeSelect
                      value={item.kind}
                      aria-label={t('kindLabel')}
                      onChange={(event) =>
                        patch(item, { kind: event.target.value as LineupMediaKind })
                      }
                      className="h-8 w-28 text-xs"
                    >
                      {KINDS.map((value) => (
                        <option key={value} value={value}>
                          {t(`kind.${value}`)}
                        </option>
                      ))}
                    </NativeSelect>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8"
                      disabled={index === 0 || pending}
                      aria-label={t('moveUp')}
                      title={t('moveUp')}
                      onClick={() => patch(item, { position: index - 1 })}
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8"
                      disabled={index === media.length - 1 || pending}
                      aria-label={t('moveDown')}
                      title={t('moveDown')}
                      onClick={() => patch(item, { position: index + 1 })}
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                    {confirming === item.id ? (
                      <span className="flex items-center gap-1">
                        <Button size="sm" variant="danger" onClick={() => remove(item)}>
                          {t('confirmDelete')}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                          {tc('cancel')}
                        </Button>
                      </span>
                    ) : (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-8"
                        aria-label={t('delete')}
                        title={t('delete')}
                        onClick={() => setConfirming(item.id)}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    )}
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}
      <Dialog open={opened !== null} onOpenChange={(open) => (open ? null : setOpened(null))}>
        {opened ? (
          <DialogContent
            title={opened.caption ?? t(`kind.${opened.kind}`)}
            closeLabel={tc('close')}
            className="max-w-5xl"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={opened.url}
              alt={opened.caption ?? t(`kind.${opened.kind}`)}
              width={opened.width}
              height={opened.height}
              className="max-h-[75dvh] w-full rounded-sm object-contain"
            />
          </DialogContent>
        ) : null}
      </Dialog>
    </section>
  );
}
