import { Panel, PanelBody, PanelHeader, Table, TBody, TD, TH, THead, TR } from '@pika-tactics/ui';
import { useFormatter, useTranslations } from 'next-intl';
import { LEETIFY_RANK_KEYS, LEETIFY_RATING_KEYS, type LeetifyProfile } from '@/lib/api-types';
import { LeetifyDataTag } from './attribution';
import { PROFILE_STAT_GROUPS, metricText } from './metrics';

/**
 * Comparaison côte à côte de deux profils Leetify : valeurs d'origine, sans
 * écart calculé ni classement (aucune métrique dérivée).
 */
export function CompareTable({
  left,
  right,
}: {
  left: { name: string; profile: LeetifyProfile };
  right: { name: string; profile: LeetifyProfile };
}) {
  const t = useTranslations('analytics');
  const tm = useTranslations('analytics.metrics');
  const format = useFormatter();
  const rows: { key: string; label: string; left: unknown; right: unknown }[] = [
    ...LEETIFY_RANK_KEYS.map((key) => ({
      key: `rank-${key}`,
      label: tm(`ranks.${key}`),
      left: left.profile.ranks?.[key],
      right: right.profile.ranks?.[key],
    })),
    ...LEETIFY_RATING_KEYS.map((key) => ({
      key: `rating-${key}`,
      label: tm(`rating.${key}`),
      left: left.profile.rating?.[key],
      right: right.profile.rating?.[key],
    })),
    ...PROFILE_STAT_GROUPS.flatMap((group) =>
      group.metrics.map((key) => ({
        key: `stat-${key}`,
        label: tm(`stats.${key}`),
        left: left.profile.stats?.[key],
        right: right.profile.stats?.[key],
      })),
    ),
  ];
  const value = (raw: unknown) => metricText(format, typeof raw === 'number' ? raw : null);
  return (
    <Panel aria-label={t('compareTitle')}>
      <PanelHeader title={t('compareTitle')} titleAs="h2" actions={<LeetifyDataTag />} />
      <PanelBody className="space-y-3">
        <p className="text-xs text-fg-3">{t('compareNote')}</p>
        <Table aria-label={t('compareTitle')}>
          <THead>
            <tr>
              <TH>{t('columns.metric')}</TH>
              <TH className="text-right">{left.name}</TH>
              <TH className="text-right">{right.name}</TH>
            </tr>
          </THead>
          <TBody>
            {rows.map((row) => (
              <TR key={row.key}>
                <TD className="text-fg-2">{row.label}</TD>
                <TD className="text-right font-mono">{value(row.left)}</TD>
                <TD className="text-right font-mono">{value(row.right)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </PanelBody>
    </Panel>
  );
}
