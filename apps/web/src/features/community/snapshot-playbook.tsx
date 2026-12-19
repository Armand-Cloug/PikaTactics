'use client';

import type { Locale } from '@pika-tactics/types';
import type { PlaybookSnapshot } from '@pika-tactics/validation';
import { Button, Callout, Dialog, DialogContent, SideBadge } from '@pika-tactics/ui';
import { Eye } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { MapDetail, PublicationMediaView } from '@/lib/api-types';
import { GrenadeBadge } from '../lineups/lineup-badges';
import { SnapshotLineup } from './snapshot-lineup';
import { SnapshotStrategy } from './snapshot-strategy';

/** Playbook publié : stratégies et lineups dans l'ordre, chacune consultable. */
export function SnapshotPlaybook({
  playbook,
  maps,
  media,
  locale,
}: {
  playbook: PlaybookSnapshot;
  maps: Record<string, MapDetail>;
  media: PublicationMediaView[];
  locale: Locale;
}) {
  const t = useTranslations('community.snapshot');
  const tc = useTranslations('common');
  const [opened, setOpened] = useState<{ type: 'strategy' | 'lineup'; index: number } | null>(null);
  const strategy = opened?.type === 'strategy' ? playbook.strategies[opened.index] : undefined;
  const lineup = opened?.type === 'lineup' ? playbook.lineups[opened.index] : undefined;
  const mapName = (slug: string) => maps[slug]?.name[locale] ?? slug;
  return (
    <div className="grid gap-5">
      {playbook.description ? <p className="text-fg-2">{playbook.description}</p> : null}
      <section aria-labelledby="pb-strategies" className="grid gap-2">
        <h2 id="pb-strategies" className="eyebrow">
          {t('strategies', { count: playbook.strategies.length })}
        </h2>
        <ol className="grid gap-2">
          {playbook.strategies.map((item, index) => (
            <li
              key={index}
              className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-bg-2 px-3 py-2"
            >
              <span className="font-mono text-xs text-accent">{index + 1}</span>
              <SideBadge side={item.strategy.side} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-fg">{item.strategy.title}</span>
                <span className="block text-xs text-fg-3">
                  {mapName(item.strategy.mapSlug)}
                  {item.note ? ` · ${item.note}` : ''}
                </span>
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setOpened({ type: 'strategy', index })}
              >
                <Eye aria-hidden />
                {t('view')}
              </Button>
            </li>
          ))}
        </ol>
      </section>
      {playbook.lineups.length > 0 ? (
        <section aria-labelledby="pb-lineups" className="grid gap-2">
          <h2 id="pb-lineups" className="eyebrow">
            {t('lineups', { count: playbook.lineups.length })}
          </h2>
          <ol className="grid gap-2 sm:grid-cols-2">
            {playbook.lineups.map((item, index) => (
              <li
                key={index}
                className="flex items-center gap-3 rounded-md border border-line bg-bg-2 px-3 py-2"
              >
                <GrenadeBadge type={item.lineup.grenade} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-fg">{item.lineup.title}</span>
                  <span className="block truncate text-xs text-fg-3">
                    {mapName(item.lineup.mapSlug)}
                    {item.note ? ` · ${item.note}` : ''}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setOpened({ type: 'lineup', index })}
                >
                  <Eye aria-hidden />
                  {t('view')}
                </Button>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      <Dialog open={opened !== null} onOpenChange={(open) => !open && setOpened(null)}>
        <DialogContent
          title={strategy?.strategy.title ?? lineup?.lineup.title ?? ''}
          closeLabel={tc('close')}
          className="max-w-6xl"
        >
          {strategy ? (
            maps[strategy.strategy.mapSlug] ? (
              <SnapshotStrategy
                key={opened?.index}
                strategy={strategy.strategy}
                map={maps[strategy.strategy.mapSlug] as MapDetail}
                locale={locale}
              />
            ) : (
              <Callout tone="warning">{t('mapUnavailable')}</Callout>
            )
          ) : null}
          {lineup ? (
            <SnapshotLineup
              lineup={lineup.lineup}
              map={maps[lineup.lineup.mapSlug] ?? null}
              media={media}
              locale={locale}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
