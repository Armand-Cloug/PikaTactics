import { Badge, Button, Callout, Panel, PanelBody, PanelHeader, SideBadge } from '@pika-tactics/ui';
import { Plus } from 'lucide-react';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { CreateStrategyDialog } from '@/features/strategies/create-strategy-dialog';
import { MapThumbnail } from '@/features/strategies/map-thumbnail';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { loadLibrary, recentStrategies } from '@/lib/strategies-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.modules');
  return { title: t('tacticalBoard') };
}

export default async function BoardHomePage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await enterLocale(params);
  const [t, ts, format, { spaces, maps }] = await Promise.all([
    getTranslations('board'),
    getTranslations('strategies'),
    getFormatter(),
    loadLibrary(),
  ]);
  const createSpaces = spaces
    .filter((space) => space.canCreate)
    .map((space) => ({
      key: space.key,
      label: space.team ? space.team.name : ts('personal'),
      teamSlug: space.team?.slug ?? null,
    }));
  const recent = recentStrategies(spaces, 8);
  const now = new Date();
  const mapNames = new Map(maps.map((map) => [map.slug, map.name[locale]]));
  const hasOfficial = maps.some((map) => map.kind === 'official');

  return (
    <PageContainer>
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('title')}
        lead={t('lead')}
        actions={<CreateStrategyDialog maps={maps} spaces={createSpaces} />}
      />

      <section aria-labelledby="maps-title" className="space-y-3">
        <h2 id="maps-title" className="eyebrow">
          {t('maps')}
        </h2>
        {!hasOfficial ? <Callout tone="info">{t('officialMissing')}</Callout> : null}
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {maps.map((map) => (
            <li
              key={map.slug}
              className="overflow-hidden rounded-md border border-line bg-bg-2 shadow-panel"
            >
              <div className="tactical-grid relative aspect-square bg-bg">
                <MapThumbnail map={map} />
                <Badge
                  tone={map.kind === 'fictional' ? 'violet' : 'neutral'}
                  className="absolute left-2 top-2"
                >
                  {map.kind === 'fictional' ? ts('fictional') : ts('official')}
                </Badge>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2.5">
                <p className="truncate font-display text-lg font-bold uppercase tracking-wide">
                  {map.name[locale]}
                </p>
                <CreateStrategyDialog
                  maps={maps}
                  spaces={createSpaces}
                  defaultMap={map.slug}
                  trigger={
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label={t('startOn', { map: map.name[locale] })}
                      title={t('startOn', { map: map.name[locale] })}
                    >
                      <Plus aria-hidden />
                    </Button>
                  }
                />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <Panel>
        <PanelHeader title={t('recent')} />
        <PanelBody>
          {recent.length === 0 ? (
            <p className="text-sm text-fg-2">{t('recentEmpty')}</p>
          ) : (
            <ul className="divide-y divide-line">
              {recent.map((strategy) => (
                <li key={strategy.id}>
                  <Link
                    href={`/board/${strategy.id}`}
                    className="flex items-center gap-3 rounded-sm px-2 py-2.5 hover:bg-raised"
                  >
                    <SideBadge side={strategy.side} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-fg">{strategy.title}</span>
                      <span className="block truncate text-xs text-fg-2">
                        {mapNames.get(strategy.mapSlug) ?? strategy.mapSlug} ·{' '}
                        {strategy.scope.type === 'team' ? strategy.scope.name : ts('personal')}
                      </span>
                    </span>
                    <span className="hidden font-mono text-xs text-fg-3 sm:inline">
                      {format.relativeTime(new Date(strategy.updatedAt), now)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </PanelBody>
      </Panel>
    </PageContainer>
  );
}
