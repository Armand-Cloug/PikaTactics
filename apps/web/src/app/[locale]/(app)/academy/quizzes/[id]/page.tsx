import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { QuizView } from '@/features/academy/quiz-view';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { loadMaps, loadQuiz } from '@/lib/academy-server';
import { apiServerFetch } from '@/lib/api-server';
import type { MapSummary, StrategySummary } from '@/lib/api-types';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { quiz } = await loadQuiz((await params).id);
  return { title: quiz.title };
}

export default async function QuizPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  await enterLocale(params);
  const { id } = await params;
  const [t, { quiz, results }] = await Promise.all([getTranslations('academy'), loadQuiz(id)]);
  let maps: MapSummary[] = [];
  let mapDetails = {};
  let strategies: { id: string; title: string }[] = [];
  if (quiz.permissions.edit) {
    const strategiesUrl =
      quiz.scope.type === 'team'
        ? `/api/v1/teams/${encodeURIComponent(quiz.scope.slug)}/strategies`
        : '/api/v1/users/me/strategies';
    const [mapList, strategyList] = await Promise.all([
      apiServerFetch<{ maps: MapSummary[] }>('/api/v1/maps'),
      apiServerFetch<{ strategies: StrategySummary[] }>(strategiesUrl),
    ]);
    maps = mapList.maps;
    strategies = strategyList.strategies.map((strategy) => ({
      id: strategy.id,
      title: strategy.title,
    }));
    mapDetails = await loadMaps([
      ...maps.map((map) => map.slug),
      ...(quiz.questions ?? []).flatMap((question) =>
        question.content && 'mapSlug' in question.content ? [question.content.mapSlug] : [],
      ),
    ]);
  }
  return (
    <PageContainer>
      <PageHeader
        eyebrow={
          <Link href="/academy" className="hover:text-fg">
            {t('title')}
          </Link>
        }
        title={quiz.title}
      />
      <QuizView
        quiz={quiz}
        results={results}
        maps={maps}
        mapDetails={mapDetails}
        strategies={strategies}
      />
    </PageContainer>
  );
}
