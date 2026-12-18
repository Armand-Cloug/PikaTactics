import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { loadMap } from '@/features/board/server-loaders';
import { LineupForm } from '@/features/lineups/lineup-form';
import { enterLocale } from '@/i18n/locale';
import { loadLineup } from '@/lib/lineups-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('lineups');
  return { title: t('edit') };
}

export default async function EditLineupPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  await enterLocale(params);
  const { id } = await params;
  const [t, lineup] = await Promise.all([getTranslations('lineups'), loadLineup(id)]);
  // Modification réservée aux éditeurs (l'API refuse de toute façon).
  if (!lineup.permissions.edit) notFound();
  return (
    <PageContainer>
      <PageHeader eyebrow={t('eyebrow')} title={t('editTitle', { title: lineup.title })} />
      <LineupForm lineup={lineup} map={await loadMap(lineup.mapSlug)} />
    </PageContainer>
  );
}
