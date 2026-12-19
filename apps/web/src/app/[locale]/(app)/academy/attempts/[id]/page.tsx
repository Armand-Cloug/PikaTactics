import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { AttemptPlayer } from '@/features/academy/attempt-player';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { loadAttempt, loadMaps } from '@/lib/academy-server';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const attempt = await loadAttempt((await params).id);
  return { title: attempt.title };
}

export default async function AttemptPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  await enterLocale(params);
  const { id } = await params;
  const [t, attempt] = await Promise.all([getTranslations('academy'), loadAttempt(id)]);
  const maps = await loadMaps(
    attempt.questions.flatMap((question) =>
      'mapSlug' in question.view ? [question.view.mapSlug] : [],
    ),
  );
  return (
    <PageContainer>
      <PageHeader
        eyebrow={
          <Link href="/academy" className="hover:text-fg">
            {t('title')}
          </Link>
        }
        title={attempt.title}
        lead={`${t(`theme.${attempt.theme}`)} · ${t(`difficulty.${attempt.difficulty}`)} · ${t(`mode.${attempt.mode}`)}`}
      />
      <AttemptPlayer attempt={attempt} maps={maps} />
    </PageContainer>
  );
}
