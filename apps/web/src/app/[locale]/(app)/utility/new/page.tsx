import { Callout } from '@pika-tactics/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { loadMap } from '@/features/board/server-loaders';
import { LineupForm } from '@/features/lineups/lineup-form';
import { enterLocale } from '@/i18n/locale';
import { loadLineupSpaces } from '@/lib/lineups-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('lineups');
  return { title: t('new') };
}

export default async function NewLineupPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ space?: string | string[]; map?: string | string[] }>;
}) {
  await enterLocale(params);
  const [t, { spaces, maps }, query] = await Promise.all([
    getTranslations('lineups'),
    loadLineupSpaces(),
    searchParams,
  ]);
  const writable = spaces
    .filter((space) => space.canCreate)
    .map((space) => ({ key: space.key, label: space.label ?? t('personal'), url: space.url }));
  const requestedMap = typeof query.map === 'string' ? query.map : null;
  const mapSlug = maps.find((map) => map.slug === requestedMap)?.slug ?? maps[0]?.slug;
  const space = typeof query.space === 'string' ? query.space : 'personal';
  return (
    <PageContainer>
      <PageHeader eyebrow={t('eyebrow')} title={t('new')} lead={t('newLead')} />
      {mapSlug ? (
        <LineupForm
          map={await loadMap(mapSlug)}
          maps={maps}
          spaces={writable}
          initialSpace={writable.some((candidate) => candidate.key === space) ? space : 'personal'}
        />
      ) : (
        <Callout tone="info">{t('noMaps')}</Callout>
      )}
    </PageContainer>
  );
}
