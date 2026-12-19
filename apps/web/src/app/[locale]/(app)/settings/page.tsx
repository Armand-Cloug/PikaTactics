import { Button, Panel, PanelBody, PanelHeader } from '@pika-tactics/ui';
import { Download } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { DeleteAccount } from '@/features/settings/delete-account';
import { PreferencesForm } from '@/features/settings/preferences-form';
import { ProfileForm } from '@/features/settings/profile-form';
import { SessionsList } from '@/features/settings/sessions-list';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { SessionView } from '@/lib/api-types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('settings');
  return { title: t('title') };
}

export default async function SettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  await enterLocale(params);
  const [t, user, { sessions }] = await Promise.all([
    getTranslations('settings'),
    getCurrentUser(),
    apiServerFetch<{ sessions: SessionView[] }>('/api/v1/auth/sessions'),
  ]);
  if (!user) return null;

  return (
    <PageContainer>
      <PageHeader eyebrow={t('eyebrow')} title={t('title')} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <PanelHeader title={t('profileTitle')} />
          <PanelBody>
            <ProfileForm
              displayName={user.displayName}
              bio={user.bio}
              personaName={user.personaName}
            />
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHeader title={t('preferencesTitle')} />
          <PanelBody>
            <PreferencesForm
              initial={user.preferences}
              timeZones={Intl.supportedValuesOf('timeZone')}
            />
          </PanelBody>
        </Panel>
      </div>
      <Panel>
        <PanelHeader title={t('sessionsTitle')} />
        <PanelBody className="space-y-3">
          <p className="text-sm text-fg-2">{t('sessionsLead')}</p>
          <SessionsList sessions={sessions} />
        </PanelBody>
      </Panel>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <PanelHeader title={t('dataTitle')} />
          <PanelBody className="space-y-3">
            <p className="text-sm text-fg-2">{t('dataLead')}</p>
            <Button asChild variant="secondary">
              <a href="/api/v1/users/me/export" download>
                <Download aria-hidden />
                {t('export')}
              </a>
            </Button>
          </PanelBody>
        </Panel>
        <Panel className="border-danger/30">
          <PanelHeader title={t('deleteTitle')} />
          <PanelBody className="space-y-3">
            <p className="text-sm text-fg-2">{t('deleteLead')}</p>
            <DeleteAccount />
          </PanelBody>
        </Panel>
      </div>
    </PageContainer>
  );
}
