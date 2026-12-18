import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { LineupLibrary } from '@/features/lineups/lineup-library';
import { enterLocale } from '@/i18n/locale';
import { loadLineupSpaces, loadLineups } from '@/lib/lineups-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.modules');
  return { title: t('utilityLab') };
}

export default async function UtilityLabPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ space?: string | string[] }>;
}) {
  await enterLocale(params);
  const [t, { spaces, maps }, query] = await Promise.all([
    getTranslations('lineups'),
    loadLineupSpaces(),
    searchParams,
  ]);
  const requested = typeof query.space === 'string' ? query.space : 'personal';
  const initial = spaces.find((space) => space.key === requested) ?? spaces[0];
  const lineups = initial ? await loadLineups(initial.url) : [];
  return (
    <PageContainer>
      <PageHeader eyebrow={t('eyebrow')} title={t('title')} lead={t('lead')} />
      <LineupLibrary
        spaces={spaces.map((space) => ({ ...space, label: space.label ?? t('personal') }))}
        maps={maps}
        initialSpace={initial?.key ?? 'personal'}
        initialLineups={lineups}
      />
    </PageContainer>
  );
}
