import { Badge, EmptyState, Panel, Table, TBody, TD, TH, THead, TR } from '@pika-tactics/ui';
import { Coins } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ExtractionPanel } from '@/features/admin/maps/extraction-panel';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { MapExtractionOverview, RuleSetSummary } from '@/lib/api-types';

const STATUS_TONE = { DRAFT: 'accent', ACTIVE: 'success', ARCHIVED: 'neutral' } as const;

export default async function AdminEconomyPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  await enterLocale(params);
  const user = await getCurrentUser();
  if (!user?.permissions.includes('admin.referential.manage')) notFound();
  const [t, format, { ruleSets }, extraction] = await Promise.all([
    getTranslations('adminEconomy'),
    getFormatter(),
    apiServerFetch<{ ruleSets: RuleSetSummary[] }>('/api/v1/admin/economy/rule-sets'),
    apiServerFetch<MapExtractionOverview>('/api/v1/admin/map-extractions?kind=ECONOMY'),
  ]);
  return (
    <div className="space-y-4">
      <div className="max-w-3xl">
        <h2 className="font-display text-2xl font-bold uppercase tracking-wide">{t('title')}</h2>
        <p className="mt-1 text-sm text-fg-2">{t('lead')}</p>
      </div>
      <ExtractionPanel initial={extraction} kind="ECONOMY" />
      {ruleSets.length === 0 ? (
        <EmptyState icon={<Coins />} title={t('emptyTitle')} description={t('emptyText')} />
      ) : (
        <Panel>
          <Table>
            <THead>
              <tr>
                <TH>{t('version')}</TH>
                <TH>{t('status')}</TH>
                <TH className="hidden md:table-cell">{t('gameBuild')}</TH>
                <TH className="hidden md:table-cell">{t('extractedAt')}</TH>
                <TH>{t('toConfirm')}</TH>
                <TH className="hidden lg:table-cell">{t('activated')}</TH>
              </tr>
            </THead>
            <TBody>
              {ruleSets.map((ruleSet) => (
                <TR key={ruleSet.id}>
                  <TD>
                    <Link
                      href={`/admin/economy/${ruleSet.id}`}
                      className="font-mono text-sm text-accent hover:underline"
                    >
                      v{ruleSet.version}
                    </Link>
                  </TD>
                  <TD>
                    <Badge tone={STATUS_TONE[ruleSet.status]}>
                      {t(`statusLabel.${ruleSet.status}`)}
                    </Badge>
                  </TD>
                  <TD className="hidden font-mono text-xs md:table-cell">
                    {ruleSet.gameBuild ?? '—'}
                  </TD>
                  <TD className="hidden text-xs md:table-cell">
                    {ruleSet.extractedAt
                      ? format.dateTime(new Date(ruleSet.extractedAt), { dateStyle: 'medium' })
                      : '—'}
                  </TD>
                  <TD>
                    {ruleSet.unconfirmed.length > 0 ? (
                      <Badge tone="danger">
                        {t('unconfirmedCount', { count: ruleSet.unconfirmed.length })}
                      </Badge>
                    ) : (
                      <Badge tone="success">{t('allConfirmed')}</Badge>
                    )}
                  </TD>
                  <TD className="hidden text-xs lg:table-cell">
                    {ruleSet.activatedAt
                      ? `${format.dateTime(new Date(ruleSet.activatedAt), { dateStyle: 'medium' })}${
                          ruleSet.activatedBy ? ` · ${ruleSet.activatedBy.name}` : ''
                        }`
                      : '—'}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
