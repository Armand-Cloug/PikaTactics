import { Panel, PanelBody } from '@pika-tactics/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { SessionForm } from '@/features/training/session-form';
import { enterLocale } from '@/i18n/locale';
import { loadMatches, loadSession } from '@/lib/training-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('training');
  return { title: t('editSession') };
}

export default async function EditSessionPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  await enterLocale(params);
  const { id } = await params;
  const [t, session] = await Promise.all([getTranslations('training'), loadSession(id)]);
  if (!session.canManage) notFound();
  const matches = await loadMatches(session.team.slug, {
    from: new Date().toISOString(),
    limit: 50,
  });
  return (
    <PageContainer>
      <PageHeader eyebrow={session.team.name} title={t('editSession')} />
      <Panel aria-label={t('editSession')} className="max-w-3xl">
        <PanelBody>
          <SessionForm
            teams={[session.team]}
            team={session.team.slug}
            rosters={[]}
            matches={matches.filter((match) => match.status === 'SCHEDULED')}
            initial={session}
            defaultStart=""
          />
        </PanelBody>
      </Panel>
    </PageContainer>
  );
}
