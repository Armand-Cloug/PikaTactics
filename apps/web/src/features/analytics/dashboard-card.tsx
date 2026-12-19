import { Panel, PanelBody, PanelHeader } from '@pika-tactics/ui';
import { ArrowRight, ChartLine } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { AnalyticsState } from '@/lib/analytics-server';
import type { AnalyticsProfileResponse, LeetifyRankKey, LeetifyRatingKey } from '@/lib/api-types';
import { LeetifyBadge, ViewOnLeetify } from './attribution';
import { leetifyProfileUrl } from './leetify-links';
import { metricText } from './metrics';

const RANKS = ['premier', 'leetify'] as const satisfies readonly LeetifyRankKey[];
const RATINGS = ['aim', 'positioning', 'utility'] as const satisfies readonly LeetifyRatingKey[];

/** Résumé des performances Leetify sur le tableau de bord (ou état explicite). */
export function DashboardPerformanceCard({
  state,
}: {
  state: AnalyticsState<AnalyticsProfileResponse>;
}) {
  const t = useTranslations('dashboard');
  const tm = useTranslations('analytics.metrics');
  const format = useFormatter();
  return (
    <Panel aria-label={t('performanceTitle')}>
      <PanelHeader
        title={
          <span className="inline-flex items-center gap-2">
            <ChartLine className="size-4 text-fg-3" aria-hidden />
            {t('performanceTitle')}
          </span>
        }
        titleAs="h2"
        actions={
          <Link
            href="/analytics"
            aria-label={t('openAnalytics')}
            title={t('openAnalytics')}
            className="grid size-8 place-items-center rounded-sm text-fg-2 hover:bg-raised hover:text-fg"
          >
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        }
      />
      <PanelBody className="space-y-3">
        {state.state === 'ok' ? (
          <>
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 text-sm">
              {RANKS.map((key) => (
                <div key={key} className="contents">
                  <dt className="text-fg-2">{tm(`ranks.${key}`)}</dt>
                  <dd className="text-right font-mono">
                    {metricText(format, state.data.profile.ranks?.[key])}
                  </dd>
                </div>
              ))}
              {RATINGS.map((key) => (
                <div key={key} className="contents">
                  <dt className="text-fg-2">{tm(`rating.${key}`)}</dt>
                  <dd className="text-right font-mono">
                    {metricText(format, state.data.profile.rating?.[key])}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <LeetifyBadge />
              <ViewOnLeetify href={leetifyProfileUrl(state.data.profile.steam64_id)} />
            </div>
          </>
        ) : (
          <p className="text-sm text-fg-2">
            {state.state === 'not_configured'
              ? t('performanceNotConfigured')
              : state.state === 'no_data'
                ? t('performanceNoData')
                : t('performanceUnavailableNow')}
          </p>
        )}
      </PanelBody>
    </Panel>
  );
}
