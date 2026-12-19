import { Button, Panel, PanelBody, PanelHeader } from '@pika-tactics/ui';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { LeetifyAttribution, LeetifyDataTag } from '@/features/analytics/attribution';
import { MatchHistoryTable } from '@/features/analytics/match-views';
import { AnalyticsStateView } from '@/features/analytics/states';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { loadAnalytics, loadMapNames, playerParam } from '@/lib/analytics-server';
import type { AnalyticsMatchesResponse } from '@/lib/api-types';

const PAGE_SIZE = 20;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('analytics');
  return { title: t('historyTitle') };
}

export default async function MatchHistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; userId: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const locale = await enterLocale(params);
  const { userId } = await params;
  const player = playerParam(userId);
  const [t, state, mapNames, query] = await Promise.all([
    getTranslations('analytics'),
    loadAnalytics<AnalyticsMatchesResponse>(`/api/v1/analytics/players/${player}/matches`),
    loadMapNames(locale),
    searchParams,
  ]);
  const back = player === 'me' ? '/analytics' : `/analytics/players/${player}`;
  const matches = state.state === 'ok' ? state.data.matches : [];
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const requested = Number(typeof query.page === 'string' ? query.page : '1');
  const page = Number.isInteger(requested) ? Math.min(Math.max(requested, 1), pages) : 1;
  const shown = matches.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pageHref = (target: number) =>
    `/analytics/players/${player}/matches${target > 1 ? `?page=${target}` : ''}`;

  return (
    <PageContainer>
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('historyTitle')}
        lead={state.state === 'ok' ? state.data.subject.name : undefined}
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href={back}>
              <ArrowLeft aria-hidden />
              {t('backToProfile')}
            </Link>
          </Button>
        }
      />
      {state.state === 'ok' ? (
        <>
          <Panel aria-label={t('historyTitle')}>
            <PanelHeader
              title={t('historyCount', { count: matches.length })}
              titleAs="h2"
              actions={<LeetifyDataTag />}
            />
            <PanelBody className="space-y-4">
              {matches.length === 0 ? (
                <p className="text-sm text-fg-2">{t('recentEmpty')}</p>
              ) : (
                <MatchHistoryTable matches={shown} player={player} mapNames={mapNames} />
              )}
              {pages > 1 ? (
                <nav
                  aria-label={t('pagination')}
                  className="flex items-center justify-between gap-3 text-sm"
                >
                  {page > 1 ? (
                    <Button asChild variant="ghost" size="sm">
                      <Link href={pageHref(page - 1)}>
                        <ChevronLeft aria-hidden />
                        {t('previous')}
                      </Link>
                    </Button>
                  ) : (
                    <span />
                  )}
                  <span className="font-mono text-xs text-fg-2">
                    {t('pageOf', { page, pages })}
                  </span>
                  {page < pages ? (
                    <Button asChild variant="ghost" size="sm">
                      <Link href={pageHref(page + 1)}>
                        {t('next')}
                        <ChevronRight aria-hidden />
                      </Link>
                    </Button>
                  ) : (
                    <span />
                  )}
                </nav>
              ) : null}
            </PanelBody>
          </Panel>
          <LeetifyAttribution source={state.data.source} />
        </>
      ) : (
        <AnalyticsStateView state={state} self={player === 'me'} />
      )}
    </PageContainer>
  );
}
