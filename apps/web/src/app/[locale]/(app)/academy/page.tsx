import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { AcademyHome } from '@/features/academy/academy-home';
import { enterLocale } from '@/i18n/locale';
import { loadAcademyHome } from '@/lib/academy-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.modules');
  return { title: t('academy') };
}

export default async function AcademyPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ review?: string }>;
}) {
  await enterLocale(params);
  const [t, data, query] = await Promise.all([
    getTranslations('academy'),
    loadAcademyHome(),
    searchParams,
  ]);
  return (
    <PageContainer>
      <PageHeader eyebrow={t('eyebrow')} title={t('title')} lead={t('lead')} />
      <AcademyHome
        overview={data.overview}
        progress={data.progress}
        spaces={data.spaces}
        focusReview={query.review === '1'}
      />
    </PageContainer>
  );
}
