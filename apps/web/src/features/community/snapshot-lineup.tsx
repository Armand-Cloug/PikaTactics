'use client';

import type { LineupSnapshot } from '@pika-tactics/validation';
import { Badge, Button, Callout, Panel, PanelBody, PanelHeader, SideBadge } from '@pika-tactics/ui';
import { ExternalLink, Layers2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { Localized, MapDetail, MapFloor, PublicationMediaView } from '@/lib/api-types';
import { GrenadeBadge } from '../lineups/lineup-badges';
import { LineupRadar } from '../lineups/lineup-radar';

/** Lineup publiée : radar, consignes, captures copiées dans la publication. */
export function SnapshotLineup({
  lineup,
  map,
  media,
  locale,
  compact = false,
}: {
  lineup: LineupSnapshot;
  map: MapDetail | null;
  media: PublicationMediaView[];
  locale: keyof Localized;
  compact?: boolean;
}) {
  const t = useTranslations('lineups');
  const tc = useTranslations('community.snapshot');
  const [floor, setFloor] = useState<MapFloor>(lineup.landing.floor);
  const files = lineup.media.flatMap((item) => {
    const file = media.find((candidate) => candidate.id === item.id);
    return file ? [{ ...file, caption: item.caption }] : [];
  });
  const videoHost = (() => {
    try {
      return lineup.videoUrl ? new URL(lineup.videoUrl).hostname : null;
    } catch {
      return null;
    }
  })();
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <GrenadeBadge type={lineup.grenade} />
          {lineup.side === 'BOTH' ? (
            <Badge>{t('side.BOTH')}</Badge>
          ) : (
            <SideBadge side={lineup.side} />
          )}
          <Badge>{t(`difficulty.${lineup.difficulty}`)}</Badge>
          {lineup.verification === 'VERIFIED' ? (
            <Badge tone="success">{tc('verifiedAtPublication')}</Badge>
          ) : null}
        </div>
        {map ? (
          <>
            {map.lower ? (
              <div role="group" aria-label={t('fields.floor')} className="flex items-center gap-1">
                <Layers2 aria-hidden className="size-4 text-fg-3" />
                {(['MAIN', 'LOWER'] as const).map((candidate) => (
                  <Button
                    key={candidate}
                    size="sm"
                    variant={floor === candidate ? 'primary' : 'ghost'}
                    aria-pressed={floor === candidate}
                    onClick={() => setFloor(candidate)}
                  >
                    {t(`fields.floors.${candidate}`)}
                  </Button>
                ))}
              </div>
            ) : null}
            <LineupRadar
              map={map}
              grenade={lineup.grenade}
              throwPoint={lineup.throw}
              landing={lineup.landing}
              floor={floor}
              labels={{ throw: t('fields.throw'), landing: t('fields.landing') }}
              className="rounded-md border border-line"
            />
            <p className="text-xs text-fg-3">
              {map.name[locale]} · {t('trajectoryNote')}
            </p>
            {map.version !== lineup.mapVersion ? (
              <Callout tone="warning">{tc('mapChanged')}</Callout>
            ) : null}
          </>
        ) : (
          <Callout tone="warning">{tc('mapUnavailable')}</Callout>
        )}
      </div>
      <div className="space-y-4">
        {lineup.description ? <p className="text-fg-2">{lineup.description}</p> : null}
        <Panel>
          <PanelHeader title={t('details.howTo')} />
          <PanelBody className="grid gap-4 text-sm">
            <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[10rem_1fr]">
              <dt className="text-fg-3">{t('fields.movement')}</dt>
              <dd className="text-fg">{t(`movement.${lineup.movement}`)}</dd>
              <dt className="text-fg-3">{t('fields.click')}</dt>
              <dd className="text-fg">{t(`click.${lineup.click}`)}</dd>
              {lineup.throwSpot ? (
                <>
                  <dt className="text-fg-3">{t('fields.throwSpot')}</dt>
                  <dd className="text-fg">{lineup.throwSpot}</dd>
                </>
              ) : null}
              {lineup.aim ? (
                <>
                  <dt className="text-fg-3">{t('fields.aim')}</dt>
                  <dd className="text-fg">{lineup.aim}</dd>
                </>
              ) : null}
            </dl>
            {lineup.instructions ? (
              <div>
                <h3 className="eyebrow mb-1">{t('fields.instructions')}</h3>
                <p className="whitespace-pre-line text-fg">{lineup.instructions}</p>
              </div>
            ) : null}
            {lineup.setpos ? (
              <div>
                <h3 className="eyebrow mb-1">{t('details.setpos')}</h3>
                <code className="block overflow-x-auto rounded-sm border border-line bg-bg px-2 py-1.5 font-mono text-xs text-fg">
                  {lineup.setpos}
                </code>
              </div>
            ) : null}
            {lineup.videoUrl && videoHost ? (
              <a
                href={lineup.videoUrl}
                target="_blank"
                rel="noopener noreferrer nofollow ugc"
                className="inline-flex items-center gap-1.5 text-accent underline-offset-4 hover:underline"
              >
                <ExternalLink aria-hidden className="size-4" />
                {t('details.external', { host: videoHost })}
              </a>
            ) : null}
          </PanelBody>
        </Panel>
        {!compact && files.length > 0 ? (
          <ul className="grid gap-3 sm:grid-cols-2" aria-label={t('media.title')}>
            {files.map((file) => (
              <li key={file.id}>
                <figure className="overflow-hidden rounded-md border border-line bg-bg">
                  <a href={file.url} target="_blank" rel="noopener noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={file.url}
                      alt={file.caption ?? t(`media.kind.${file.kind}`)}
                      width={file.width}
                      height={file.height}
                      loading="lazy"
                      className="aspect-video w-full object-cover"
                    />
                  </a>
                  <figcaption className="px-2 py-1.5 text-xs text-fg-2">
                    <span className="eyebrow mr-1">{t(`media.kind.${file.kind}`)}</span>
                    {file.caption}
                  </figcaption>
                </figure>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
