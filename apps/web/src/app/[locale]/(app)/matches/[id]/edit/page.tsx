import { Panel, PanelBody } from '@pika-tactics/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { MatchForm } from '@/features/matches/match-form';
import { enterLocale } from '@/i18n/locale';
import { loadMatch } from '@/lib/training-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('matches');
  return { title: t('editMatch') };
}

export default async function EditMatchPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  await enterLocale(params);
  const { id } = await params;
  const [t, match] = await Promise.all([getTranslations('matches'), loadMatch(id)]);
  if (!match.canManage) notFound();
  return (
    <PageContainer>
      <PageHeader eyebrow={match.team.name} title={t('editMatch')} />
      <Panel aria-label={t('editMatch')} className="max-w-3xl">
        <PanelBody>
          <MatchForm
            teams={[match.team]}
            team={match.team.slug}
            rosters={[]}
            initial={match}
            defaultStart=""
            activeDutyCount={0}
          />
        </PanelBody>
      </Panel>
    </PageContainer>
  );
}
