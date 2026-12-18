import { Badge, Panel, PanelBody, PanelHeader, Stat } from '@pika-tactics/ui';
import { getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { apiServerFetch } from '@/lib/api-server';

interface SystemStatus {
  version: string;
  commit: string | null;
  services: {
    database: 'ok' | 'error';
    cache: 'ok' | 'error';
    steamProfileApi: 'configured' | 'public_profile';
    leetify: 'not_implemented';
  };
  counts: { users: number; activeSessions: number; teams: number };
  metrics: { uptimeSeconds: number };
}

const TONE = {
  ok: 'success',
  configured: 'success',
  error: 'danger',
  not_configured: 'neutral',
  public_profile: 'neutral',
  not_implemented: 'neutral',
} as const;

export default async function AdminOverviewPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  await enterLocale(params);
  const [t, status] = await Promise.all([
    getTranslations('admin'),
    apiServerFetch<SystemStatus>('/api/v1/admin/system'),
  ]);
  const hours = Math.floor(status.metrics.uptimeSeconds / 3600);
  const minutes = Math.floor((status.metrics.uptimeSeconds % 3600) / 60);
  const services = [
    ['database', status.services.database],
    ['cache', status.services.cache],
    ['steamApi', status.services.steamProfileApi],
    ['leetify', status.services.leetify],
  ] as const;

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Panel className="lg:col-span-2">
        <PanelHeader title={t('services')} />
        <ul className="divide-y divide-line">
          {services.map(([key, value]) => (
            <li key={key} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <span>{t(key)}</span>
              <Badge tone={TONE[value]}>{t(`status.${value}`)}</Badge>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel>
        <PanelHeader title={t('version')} />
        <PanelBody className="space-y-4">
          <Stat label={t('version')} value={status.version} hint={status.commit ?? undefined} />
          <Stat label={t('uptime')} value={`${hours}h${String(minutes).padStart(2, '0')}`} />
        </PanelBody>
      </Panel>
      <Panel className="lg:col-span-3">
        <PanelBody className="grid gap-6 sm:grid-cols-3">
          <Stat label={t('counts.users')} value={status.counts.users} />
          <Stat label={t('counts.activeSessions')} value={status.counts.activeSessions} />
          <Stat label={t('counts.teams')} value={status.counts.teams} />
        </PanelBody>
      </Panel>
    </div>
  );
}
