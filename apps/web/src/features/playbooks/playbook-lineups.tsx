'use client';

import { Button, Callout, Input } from '@pika-tactics/ui';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { LineupSummary, Localized, MapSummary, PlaybookDetail } from '@/lib/api-types';
import { GrenadeBadge, VerificationBadge } from '../lineups/lineup-badges';

interface Item {
  lineup: LineupSummary;
  note: string;
}

/**
 * Lineups d'un playbook (Utility Lab) : liste ordonnée avec note. L'ajout se
 * fait depuis la fiche d'une lineup (« Ajouter à un playbook »).
 */
export function PlaybookLineups({
  playbook,
  maps,
}: {
  playbook: PlaybookDetail;
  maps: MapSummary[];
}) {
  const t = useTranslations('playbooks.lineups');
  const locale = useLocale() as keyof Localized;
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [items, setItems] = useState<Item[]>(() =>
    playbook.lineups.map((item) => ({ lineup: item.lineup, note: item.note ?? '' })),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const canEdit = playbook.permissions.edit;
  const mapNames = useMemo(
    () => new Map(maps.map((map) => [map.slug, map.name[locale]])),
    [maps, locale],
  );

  function save(next: Item[]) {
    const previous = items;
    setItems(next);
    setError(null);
    startTransition(async () => {
      try {
        await apiFetch(`/api/v1/playbooks/${playbook.id}`, {
          method: 'PATCH',
          json: {
            lineups: next.map((item) => ({
              lineupId: item.lineup.id,
              ...(item.note.trim() ? { note: item.note.trim() } : {}),
            })),
          },
        });
        router.refresh();
      } catch (caught) {
        setItems(previous);
        setError(toMessage(caught));
      }
    });
  }

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    save(next);
  }

  return (
    <section aria-labelledby="playbook-lineups" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="playbook-lineups"
          className="font-display text-xl font-bold uppercase tracking-wide text-fg"
        >
          {t('title')}
        </h2>
        <Link href="/utility" className="text-sm text-accent hover:underline">
          {t('library')}
        </Link>
      </div>
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
      {items.length === 0 ? (
        <p className="text-sm text-fg-2">{canEdit ? t('emptyEdit') : t('empty')}</p>
      ) : (
        <ol aria-label={t('title')} className="grid gap-2">
          {items.map((item, index) => (
            <li
              key={item.lineup.id}
              className="grid gap-2 rounded-md border border-line bg-bg-2 p-3 sm:grid-cols-[2rem_1fr_auto] sm:items-center"
            >
              <span className="font-mono text-lg text-accent">{index + 1}</span>
              <div className="min-w-0 space-y-1">
                <p className="eyebrow truncate">
                  {mapNames.get(item.lineup.mapSlug) ?? item.lineup.mapSlug}
                </p>
                <p className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/utility/${item.lineup.id}`}
                    className="truncate font-medium text-fg hover:text-accent"
                  >
                    {item.lineup.title}
                  </Link>
                  <GrenadeBadge type={item.lineup.grenade} />
                  <VerificationBadge lineup={item.lineup} />
                </p>
                {canEdit ? (
                  <Input
                    aria-label={t('noteOf', { title: item.lineup.title })}
                    placeholder={t('notePlaceholder')}
                    defaultValue={item.note}
                    maxLength={200}
                    className="h-8 text-sm"
                    onBlur={(event) => {
                      const note = event.target.value;
                      if (note.trim() === item.note.trim()) return;
                      save(items.map((entry, i) => (i === index ? { ...entry, note } : entry)));
                    }}
                  />
                ) : item.note ? (
                  <p className="text-sm text-fg-2">{item.note}</p>
                ) : null}
              </div>
              {canEdit ? (
                <div className="flex flex-wrap gap-1 sm:justify-end">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t('moveUp', { title: item.lineup.title })}
                    disabled={pending || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp aria-hidden />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t('moveDown', { title: item.lineup.title })}
                    disabled={pending || index === items.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown aria-hidden />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t('remove', { title: item.lineup.title })}
                    disabled={pending}
                    onClick={() => save(items.filter((_, i) => i !== index))}
                  >
                    <X aria-hidden />
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
