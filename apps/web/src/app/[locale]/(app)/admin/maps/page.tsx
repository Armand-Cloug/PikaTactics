import { Badge, EmptyState, Panel, Table, TBody, TD, TH, THead, TR } from '@pika-tactics/ui';
import { Map as MapIcon } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { DeclareMapDialog } from '@/features/admin/maps/declare-map-dialog';
import { ExtractionPanel } from '@/features/admin/maps/extraction-panel';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { AdminMap, MapExtractionOverview } from '@/lib/api-types';

export default async function AdminMapsPage({ params }: { params: Promise<{ locale: string }> }) {
  await enterLocale(params);
  const user = await getCurrentUser();
  if (!user?.permissions.includes('admin.referential.manage')) notFound();
  const [t, { maps }, extraction] = await Promise.all([
    getTranslations('adminMaps'),
    apiServerFetch<{ maps: AdminMap[] }>('/api/v1/admin/maps'),
    apiServerFetch<MapExtractionOverview>('/api/v1/admin/map-extractions'),
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h2 className="font-display text-2xl font-bold uppercase tracking-wide">{t('title')}</h2>
          <p className="mt-1 text-sm text-fg-2">{t('lead')}</p>
        </div>
        <DeclareMapDialog />
      </div>
      <ExtractionPanel initial={extraction} />
      {maps.length === 0 ? (
        <EmptyState icon={<MapIcon />} title={t('title')} description={t('empty')} />
      ) : (
        <Panel>
          <Table>
            <THead>
              <tr>
                <TH>{t('slug')}</TH>
                <TH>{t('name')}</TH>
                <TH>{t('activation')}</TH>
                <TH className="hidden md:table-cell">{t('background')}</TH>
                <TH className="hidden md:table-cell">{t('calloutsTitle')}</TH>
                <TH className="hidden lg:table-cell">{t('gameBuild')}</TH>
                <TH className="hidden lg:table-cell">{t('version.column')}</TH>
              </tr>
            </THead>
            <TBody>
              {maps.map((map) => (
                <TR key={map.id}>
                  <TD>
                    <Link
                      href={`/admin/maps/${map.slug}`}
                      className="font-mono text-sm text-accent hover:underline"
                    >
                      {map.slug}
                    </Link>
                  </TD>
                  <TD>{map.name}</TD>
                  <TD>
                    <Badge tone={map.active ? 'success' : 'neutral'}>
                      {map.active ? t('active') : t('inactive')}
                    </Badge>
                  </TD>
                  <TD className="hidden font-mono text-xs text-fg-2 md:table-cell">
                    {map.background
                      ? `${map.background.width}×${map.background.height}`
                      : t('noBackground')}
                  </TD>
                  <TD className="hidden font-mono text-xs text-fg-2 md:table-cell">
                    {map.callouts.length}
                  </TD>
                  <TD className="hidden font-mono text-xs text-fg-2 lg:table-cell">
                    {map.gameBuild ?? '—'}
                  </TD>
                  <TD className="hidden font-mono text-xs text-fg-2 lg:table-cell">
                    v{map.layoutVersion} · {t('lineups', { count: map.lineupCount })}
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
