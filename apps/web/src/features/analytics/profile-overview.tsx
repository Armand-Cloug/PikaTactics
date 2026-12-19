import {
  Badge,
  Panel,
  PanelBody,
  PanelHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '@pika-tactics/ui';
import { ArrowRight } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import {
  LEETIFY_RANK_KEYS,
  LEETIFY_RATING_KEYS,
  type AnalyticsProfileResponse,
  type LeetifyRecentMatch,
} from '@/lib/api-types';
import { LeetifyDataTag, ViewOnLeetify } from './attribution';
import { leetifyMatchUrl } from './leetify-links';
import { PROFILE_STAT_GROUPS, mapBreakdown, metricText } from './metrics';

export type MapNames = Record<string, string>;

function MetricTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 rounded-md border border-line bg-bg px-3 py-2.5">
      <dt className="font-display text-xs font-bold uppercase tracking-[0.1em] text-fg-2">
        {label}
      </dt>
      <dd className="font-mono text-lg leading-6 text-fg">{value}</dd>
    </div>
  );
}

export function scoreText(score: LeetifyRecentMatch['score']): string {
  if (!score || score.length !== 2) return '—';
  return score.map((value) => (typeof value === 'number' ? String(value) : '—')).join(' – ');
}

/** Résultat tel que Leetify le nomme ; libellé traduit seulement pour les valeurs connues. */
export function OutcomeBadge({ outcome }: { outcome: string | null | undefined }) {
  const t = useTranslations('analytics.outcomes');
  if (!outcome) return <span className="text-fg-3">—</span>;
  const known = outcome === 'win' || outcome === 'loss' || outcome === 'tie';
  return (
    <Badge tone={outcome === 'win' ? 'success' : outcome === 'loss' ? 'danger' : 'neutral'}>
      {known ? t(outcome) : outcome}
    </Badge>
  );
}

export function ProfileOverview({
  data,
  mapNames,
  player,
}: {
  data: AnalyticsProfileResponse;
  mapNames: MapNames;
  /** Segment d'URL du joueur (`me` ou identifiant). */
  player: string;
}) {
  const t = useTranslations('analytics');
  const tm = useTranslations('analytics.metrics');
  const format = useFormatter();
  const { profile } = data;
  const recent = profile.recent_matches ?? [];
  const maps = mapBreakdown(recent);
  const competitive = new Map(
    (profile.ranks?.competitive ?? []).map((entry) => [entry.map_name, entry.rank]),
  );
  const mapLabel = (slug: string) => mapNames[slug] ?? slug;

  return (
    <div className="grid grid-cols-1 gap-5">
      <Panel aria-label={t('ranksTitle')}>
        <PanelHeader title={t('ranksTitle')} actions={<LeetifyDataTag />} />
        <PanelBody>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {LEETIFY_RANK_KEYS.map((key) => (
              <MetricTile
                key={key}
                label={tm(`ranks.${key}`)}
                value={metricText(format, profile.ranks?.[key])}
              />
            ))}
          </dl>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-fg-2">{tm('winrate')}</dt>
            <dd className="font-mono">{metricText(format, profile.winrate)}</dd>
            <dt className="text-fg-2">{tm('total_matches')}</dt>
            <dd className="font-mono">{metricText(format, profile.total_matches)}</dd>
            <dt className="text-fg-2">{tm('first_match_date')}</dt>
            <dd className="font-mono">
              {profile.first_match_date
                ? format.dateTime(new Date(profile.first_match_date), { dateStyle: 'medium' })
                : '—'}
            </dd>
            {profile.privacy_mode ? (
              <>
                <dt className="text-fg-2">{tm('privacy_mode')}</dt>
                <dd className="font-mono">{profile.privacy_mode}</dd>
              </>
            ) : null}
          </dl>
        </PanelBody>
      </Panel>

      <Panel aria-label={t('ratingTitle')}>
        <PanelHeader title={t('ratingTitle')} actions={<LeetifyDataTag />} />
        <PanelBody className="space-y-3">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
            {LEETIFY_RATING_KEYS.map((key) => (
              <MetricTile
                key={key}
                label={tm(`rating.${key}`)}
                value={metricText(format, profile.rating?.[key])}
              />
            ))}
          </dl>
          <p className="text-xs text-fg-3">{t('metricsNote')}</p>
        </PanelBody>
      </Panel>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {PROFILE_STAT_GROUPS.map((group) => (
          <Panel key={group.key} aria-label={t(`groups.${group.key}`)}>
            <PanelHeader
              title={t(`groups.${group.key}`)}
              titleAs="h2"
              actions={<LeetifyDataTag />}
            />
            <PanelBody>
              <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm">
                {group.metrics.map((key) => (
                  <div key={key} className="contents">
                    <dt className="text-fg-2">{tm(`stats.${key}`)}</dt>
                    <dd className="text-right font-mono text-fg">
                      {metricText(format, profile.stats?.[key])}
                    </dd>
                  </div>
                ))}
              </dl>
            </PanelBody>
          </Panel>
        ))}
      </div>

      <Panel aria-label={t('recentTitle')}>
        <PanelHeader
          title={t('recentTitle')}
          titleAs="h2"
          actions={
            <Link
              href={`/analytics/players/${player}/matches`}
              className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
            >
              {t('historyLink')}
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          }
        />
        <PanelBody>
          {recent.length === 0 ? (
            <p className="text-sm text-fg-2">{t('recentEmpty')}</p>
          ) : (
            <Table aria-label={t('recentTitle')}>
              <THead>
                <tr>
                  <TH>{t('columns.date')}</TH>
                  <TH>{t('columns.map')}</TH>
                  <TH>{tm('recent.data_source')}</TH>
                  <TH>{tm('recent.outcome')}</TH>
                  <TH>{tm('recent.score')}</TH>
                  <TH className="text-right">{tm('recent.leetify_rating')}</TH>
                  <TH>
                    <span className="sr-only">{t('columns.links')}</span>
                  </TH>
                </tr>
              </THead>
              <TBody>
                {recent.map((match) => (
                  <TR key={match.id}>
                    <TD className="whitespace-nowrap font-mono text-xs">
                      {match.finished_at
                        ? format.dateTime(new Date(match.finished_at), {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })
                        : '—'}
                    </TD>
                    <TD className="whitespace-nowrap">{mapLabel(match.map_name ?? '—')}</TD>
                    <TD className="whitespace-nowrap font-mono text-xs">
                      {match.data_source ?? '—'}
                    </TD>
                    <TD>
                      <OutcomeBadge outcome={match.outcome} />
                    </TD>
                    <TD className="whitespace-nowrap font-mono">{scoreText(match.score)}</TD>
                    <TD className="text-right font-mono">
                      {metricText(format, match.leetify_rating)}
                    </TD>
                    <TD className="whitespace-nowrap text-right">
                      <span className="inline-flex items-center gap-3">
                        <Link
                          href={`/analytics/players/${player}/matches/${encodeURIComponent(match.id)}`}
                          className="text-sm font-medium text-accent hover:underline"
                        >
                          {t('details')}
                        </Link>
                        <ViewOnLeetify href={leetifyMatchUrl(match.id)} />
                      </span>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </PanelBody>
      </Panel>

      <Panel aria-label={t('mapsTitle')}>
        <PanelHeader title={t('mapsTitle')} titleAs="h2" />
        <PanelBody className="space-y-3">
          <p className="text-xs text-fg-3">{t('mapsNote', { count: recent.length })}</p>
          {maps.length === 0 && competitive.size === 0 ? (
            <p className="text-sm text-fg-2">{t('recentEmpty')}</p>
          ) : (
            <Table aria-label={t('mapsTitle')}>
              <THead>
                <tr>
                  <TH>{t('columns.map')}</TH>
                  <TH className="text-right">{tm('ranks.competitive')}</TH>
                  <TH className="text-right">{t('columns.recentMatches')}</TH>
                  <TH>{t('columns.outcomes')}</TH>
                </tr>
              </THead>
              <TBody>
                {[
                  ...maps,
                  ...[...competitive.keys()]
                    .filter((map) => !maps.some((entry) => entry.map === map))
                    .map((map) => ({ map, matches: 0, outcomes: {} as Record<string, number> })),
                ].map((entry) => (
                  <TR key={entry.map}>
                    <TD className="whitespace-nowrap">{mapLabel(entry.map)}</TD>
                    <TD className="text-right font-mono">
                      {metricText(format, competitive.get(entry.map))}
                    </TD>
                    <TD className="text-right font-mono">{entry.matches}</TD>
                    <TD>
                      <span className="flex flex-wrap gap-1.5">
                        {Object.entries(entry.outcomes).map(([outcome, count]) => (
                          <span key={outcome} className="inline-flex items-center gap-1">
                            <OutcomeBadge outcome={outcome === '—' ? null : outcome} />
                            <span className="font-mono text-xs">×{count}</span>
                          </span>
                        ))}
                      </span>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </PanelBody>
      </Panel>
    </div>
  );
}
