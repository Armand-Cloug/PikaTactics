import { Button } from '@pika-tactics/ui';
import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { LeetifyAttribution } from '@/features/analytics/attribution';
import { MatchDetail } from '@/features/analytics/match-views';
import { AnalyticsStateView } from '@/features/analytics/states';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { loadAnalytics, loadMapNames, playerParam } from '@/lib/analytics-server';
import type { AnalyticsMatchResponse } from '@/lib/api-types';

const GAME_ID = /^[A-Za-z0-9-]{1,64}$/;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('analytics');
  return { title: t('matchTitle') };
}

export default async function MatchPage({
  params,
}: {
  params: Promise<{ locale: string; userId: string; gameId: string }>;
}) {
  const locale = await enterLocale(params);
  const { userId, gameId } = await params;
  const player = playerParam(userId);
  if (!GAME_ID.test(gameId)) notFound();
  const [t, state, mapNames] = await Promise.all([
    getTranslations('analytics'),
    loadAnalytics<AnalyticsMatchResponse>(
      `/api/v1/analytics/players/${player}/matches/${encodeURIComponent(gameId)}`,
    ),
    loadMapNames(locale),
  ]);

  return (
    <PageContainer>
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('matchTitle')}
        lead={state.state === 'ok' ? state.data.subject.name : undefined}
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href={`/analytics/players/${player}/matches`}>
              <ArrowLeft aria-hidden />
              {t('backToHistory')}
            </Link>
          </Button>
        }
      />
      {state.state === 'ok' ? (
        <>
          <MatchDetail
            match={state.data.match}
            steamId={state.data.subject.steamId64}
            mapNames={mapNames}
          />
          <LeetifyAttribution source={state.data.source} />
        </>
      ) : (
        <AnalyticsStateView state={state} self={player === 'me'} />
      )}
    </PageContainer>
  );
}
