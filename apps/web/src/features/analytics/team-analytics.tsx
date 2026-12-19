import { Avatar, Badge, Table, TBody, TD, TH, THead, TR } from '@pika-tactics/ui';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { LeetifyRankKey, LeetifyRatingKey, TeamMemberAnalytics } from '@/lib/api-types';
import { metricText } from './metrics';

const RANK_COLUMNS = ['premier', 'leetify'] as const satisfies readonly LeetifyRankKey[];
const RATING_COLUMNS = [
  'aim',
  'positioning',
  'utility',
  'clutch',
  'opening',
] as const satisfies readonly LeetifyRatingKey[];

/** Vue d'équipe : métriques Leetify côte à côte, sans moyenne ni total calculé. */
export function TeamAnalyticsTable({ members }: { members: TeamMemberAnalytics[] }) {
  const t = useTranslations('analytics');
  const tm = useTranslations('analytics.metrics');
  const format = useFormatter();
  return (
    <Table aria-label={t('team.tableLabel')}>
      <THead>
        <tr>
          <TH>{t('columns.player')}</TH>
          <TH>{t('team.status')}</TH>
          {RANK_COLUMNS.map((key) => (
            <TH key={key} className="text-right">
              {tm(`ranks.${key}`)}
            </TH>
          ))}
          {RATING_COLUMNS.map((key) => (
            <TH key={key} className="text-right">
              {tm(`rating.${key}`)}
            </TH>
          ))}
          <TH className="text-right">{tm('winrate')}</TH>
          <TH className="text-right">{tm('total_matches')}</TH>
        </tr>
      </THead>
      <TBody>
        {members.map((member) => {
          const summary = member.summary;
          const href = member.self ? '/analytics' : `/analytics/players/${member.user.id}`;
          return (
            <TR key={member.user.id}>
              <TD className="whitespace-nowrap">
                <span className="inline-flex items-center gap-2">
                  <Avatar src={member.user.avatarUrl} name={member.user.name} size={28} />
                  {member.status === 'ok' ? (
                    <Link
                      href={href}
                      className="font-medium text-fg hover:text-accent hover:underline"
                    >
                      {member.user.name}
                    </Link>
                  ) : (
                    <span className="font-medium">{member.user.name}</span>
                  )}
                  {member.self ? <Badge tone="accent">{t('you')}</Badge> : null}
                </span>
              </TD>
              <TD className="whitespace-nowrap text-xs text-fg-2">
                {member.status === 'not_shared' && member.self
                  ? t('team.statusSelfNotShared')
                  : t(`team.statuses.${member.status}`)}
              </TD>
              {RANK_COLUMNS.map((key) => (
                <TD key={key} className="text-right font-mono">
                  {metricText(format, summary?.ranks?.[key])}
                </TD>
              ))}
              {RATING_COLUMNS.map((key) => (
                <TD key={key} className="text-right font-mono">
                  {metricText(format, summary?.rating?.[key])}
                </TD>
              ))}
              <TD className="text-right font-mono">{metricText(format, summary?.winrate)}</TD>
              <TD className="text-right font-mono">{metricText(format, summary?.totalMatches)}</TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}
