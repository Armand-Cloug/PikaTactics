import { Button, EmptyState, Panel, Table, TBody, TD, TH, THead, TR } from '@pika-tactics/ui';
import { getFormatter, getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { notFound } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';

interface AuditEntry {
  id: string;
  action: string;
  actor: { id: string; name: string } | null;
  targetType: string | null;
  targetId: string | null;
  requestId: string | null;
  createdAt: string;
}

export default async function AdminAuditPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ cursor?: string }>;
}) {
  await enterLocale(params);
  const me = await getCurrentUser();
  if (!me?.permissions.includes('admin.audit.read')) notFound();
  const { cursor } = await searchParams;
  const query = new URLSearchParams({ limit: '50' });
  if (cursor && /^[a-z0-9]{20,32}$/.test(cursor)) query.set('cursor', cursor);
  const [t, format, { entries, nextCursor }] = await Promise.all([
    getTranslations('admin'),
    getFormatter(),
    apiServerFetch<{ entries: AuditEntry[]; nextCursor: string | null }>(
      `/api/v1/admin/audit?${query}`,
    ),
  ]);

  return (
    <div className="space-y-4">
      {entries.length === 0 ? (
        <EmptyState title={t('noEntries')} />
      ) : (
        <Panel>
          <Table>
            <THead>
              <tr>
                <TH>{t('date')}</TH>
                <TH>{t('action')}</TH>
                <TH>{t('actor')}</TH>
                <TH className="hidden md:table-cell">{t('target')}</TH>
              </tr>
            </THead>
            <TBody>
              {entries.map((entry) => (
                <TR key={entry.id}>
                  <TD className="whitespace-nowrap font-mono text-xs text-fg-2">
                    {format.dateTime(new Date(entry.createdAt), {
                      dateStyle: 'short',
                      timeStyle: 'medium',
                    })}
                  </TD>
                  <TD className="font-mono text-xs">{entry.action}</TD>
                  <TD>{entry.actor?.name ?? <span className="text-fg-3">{t('system')}</span>}</TD>
                  <TD className="hidden font-mono text-xs text-fg-2 md:table-cell">
                    {entry.targetType ? `${entry.targetType}:${entry.targetId ?? ''}` : '—'}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Panel>
      )}
      {nextCursor ? (
        <Button asChild variant="outline" size="sm">
          <Link href={{ pathname: '/admin/audit', query: { cursor: nextCursor } }}>
            {t('loadMore')}
          </Link>
        </Button>
      ) : null}
    </div>
  );
}
