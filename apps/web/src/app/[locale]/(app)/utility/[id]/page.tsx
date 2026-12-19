import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { loadMap } from '@/features/board/server-loaders';
import { LineupView } from '@/features/lineups/lineup-view';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { loadLineup, loadLineupSpaces } from '@/lib/lineups-server';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const lineup = await loadLineup(id);
  return { title: lineup.title };
}

export default async function LineupPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  await enterLocale(params);
  const { id } = await params;
  const [t, lineup, { spaces }, query] = await Promise.all([
    getTranslations('lineups'),
    loadLineup(id),
    loadLineupSpaces(),
    searchParams,
  ]);
  const map = await loadMap(lineup.mapSlug);
  const teams = spaces.flatMap((space) =>
    space.teamSlug && space.canCreate && space.label
      ? [{ slug: space.teamSlug, name: space.label }]
      : [],
  );
  const canShare =
    lineup.scope.type === 'personal'
      ? true
      : spaces.some(
          (space) =>
            lineup.scope.type === 'team' && space.teamSlug === lineup.scope.slug && space.canShare,
        );
  const back =
    lineup.scope.type === 'team' ? `/utility?space=team:${lineup.scope.slug}` : '/utility';
  return (
    <PageContainer>
      <PageHeader
        eyebrow={
          <Link href={back} className="hover:text-fg">
            {t('eyebrow')}
          </Link>
        }
        title={lineup.title}
      />
      <LineupView
        lineup={lineup}
        map={map}
        teams={teams}
        created={query.created === '1'}
        canShare={canShare}
      />
    </PageContainer>
  );
}
