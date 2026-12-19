import {
  Badge,
  Callout,
  Panel,
  PanelBody,
  PanelHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  cn,
} from '@pika-tactics/ui';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type {
  LeetifyCompactMatch,
  LeetifyMatch,
  LeetifyPlayerStats,
  LeetifyTeamScore,
} from '@/lib/api-types';
import { LeetifyDataTag, ViewOnLeetify } from './attribution';
import { leetifyMatchUrl } from './leetify-links';
import { HISTORY_COLUMNS, PLAYER_STAT_GROUPS, SCOREBOARD_COLUMNS, metricText } from './metrics';
import type { MapNames } from './profile-overview';

/** Score de l'équipe du joueur puis de l'adversaire, tels que Leetify les fournit. */
export function teamScoreText(
  scores: LeetifyTeamScore[] | undefined,
  team: number | null | undefined,
): string {
  if (!scores || scores.length !== 2) return '—';
  const ordered =
    typeof team === 'number'
      ? [...scores].sort((a, b) => (a.team_number === team ? -1 : b.team_number === team ? 1 : 0))
      : scores;
  return ordered.map((entry) => (typeof entry.score === 'number' ? entry.score : '—')).join(' – ');
}

export function MatchHistoryTable({
  matches,
  player,
  mapNames,
}: {
  matches: LeetifyCompactMatch[];
  player: string;
  mapNames: MapNames;
}) {
  const t = useTranslations('analytics');
  const tm = useTranslations('analytics.metrics');
  const format = useFormatter();
  return (
    <Table aria-label={t('historyTitle')}>
      <THead>
        <tr>
          <TH>{t('columns.date')}</TH>
          <TH>{t('columns.map')}</TH>
          <TH>{tm('recent.data_source')}</TH>
          <TH>{tm('recent.score')}</TH>
          {HISTORY_COLUMNS.map((key) => (
            <TH key={key} className="text-right">
              {tm(`player.${key}`)}
            </TH>
          ))}
          <TH>
            <span className="sr-only">{t('columns.links')}</span>
          </TH>
        </tr>
      </THead>
      <TBody>
        {matches.map((match) => (
          <TR key={match.id}>
            <TD className="whitespace-nowrap font-mono text-xs">
              {match.finished_at
                ? format.dateTime(new Date(match.finished_at), {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })
                : '—'}
            </TD>
            <TD className="whitespace-nowrap">
              {mapNames[match.map_name ?? ''] ?? match.map_name ?? '—'}
            </TD>
            <TD className="whitespace-nowrap font-mono text-xs">{match.data_source ?? '—'}</TD>
            <TD className="whitespace-nowrap font-mono">
              {teamScoreText(match.team_scores, match.player?.initial_team_number)}
            </TD>
            {HISTORY_COLUMNS.map((key) => (
              <TD key={key} className="text-right font-mono">
                {metricText(format, match.player?.[key])}
              </TD>
            ))}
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
  );
}

function Scoreboard({
  title,
  rows,
  highlight,
}: {
  title: string;
  rows: LeetifyPlayerStats[];
  highlight: string;
}) {
  const t = useTranslations('analytics');
  const tm = useTranslations('analytics.metrics');
  const format = useFormatter();
  return (
    <Table aria-label={title}>
      <caption className="pb-2 text-left font-display text-sm font-bold uppercase tracking-wider text-fg">
        {title}
      </caption>
      <THead>
        <tr>
          <TH>{t('columns.player')}</TH>
          {SCOREBOARD_COLUMNS.map((key) => (
            <TH key={key} className="text-right">
              {tm(`player.${key}`)}
            </TH>
          ))}
        </tr>
      </THead>
      <TBody>
        {rows.map((row) => (
          <TR key={row.steam64_id} className={cn(row.steam64_id === highlight && 'bg-accent/5')}>
            <TD className="whitespace-nowrap">
              <span className="font-medium">{row.name ?? row.steam64_id}</span>
              {row.steam64_id === highlight ? (
                <Badge tone="accent" className="ml-2">
                  {t('selectedPlayer')}
                </Badge>
              ) : null}
            </TD>
            {SCOREBOARD_COLUMNS.map((key) => (
              <TD key={key} className="text-right font-mono">
                {metricText(format, row[key])}
              </TD>
            ))}
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

export function MatchDetail({
  match,
  steamId,
  mapNames,
}: {
  match: LeetifyMatch;
  steamId: string;
  mapNames: MapNames;
}) {
  const t = useTranslations('analytics');
  const tm = useTranslations('analytics.metrics');
  const format = useFormatter();
  const stats = match.stats ?? [];
  const me = stats.find((row) => row.steam64_id === steamId) ?? null;
  const teams = [...new Set(stats.map((row) => row.initial_team_number ?? 0))].sort((a, b) =>
    a === me?.initial_team_number ? -1 : b === me?.initial_team_number ? 1 : a - b,
  );

  return (
    <div className="grid grid-cols-1 gap-5">
      <Panel aria-label={t('matchSummary')}>
        <PanelHeader
          title={mapNames[match.map_name ?? ''] ?? match.map_name ?? '—'}
          actions={
            <span className="inline-flex items-center gap-3">
              <LeetifyDataTag />
              <ViewOnLeetify href={leetifyMatchUrl(match.id)} />
            </span>
          }
        />
        <PanelBody className="space-y-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-fg-2">{t('columns.date')}</dt>
            <dd className="font-mono">
              {match.finished_at
                ? format.dateTime(new Date(match.finished_at), {
                    dateStyle: 'long',
                    timeStyle: 'short',
                  })
                : '—'}
            </dd>
            <dt className="text-fg-2">{tm('recent.data_source')}</dt>
            <dd className="font-mono">{match.data_source ?? '—'}</dd>
            <dt className="text-fg-2">{tm('recent.score')}</dt>
            <dd className="font-mono">
              {teamScoreText(match.team_scores, me?.initial_team_number)}
            </dd>
          </dl>
          {match.has_banned_player ? <Callout tone="warning">{t('bannedPlayer')}</Callout> : null}
          <div className="grid grid-cols-1 gap-6">
            {teams.map((team, index) => (
              <Scoreboard
                key={team}
                title={index === 0 && me ? t('teamOfPlayer') : t('teamNumber', { number: team })}
                rows={stats
                  .filter((row) => (row.initial_team_number ?? 0) === team)
                  .sort(
                    (a, b) => (b.leetify_rating ?? -Infinity) - (a.leetify_rating ?? -Infinity),
                  )}
                highlight={steamId}
              />
            ))}
          </div>
        </PanelBody>
      </Panel>

      {me ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {PLAYER_STAT_GROUPS.map((group) => (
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
                      <dt className="text-fg-2">{tm(`player.${key}`)}</dt>
                      <dd className="text-right font-mono">{metricText(format, me[key])}</dd>
                    </div>
                  ))}
                </dl>
              </PanelBody>
            </Panel>
          ))}
        </div>
      ) : null}
    </div>
  );
}
