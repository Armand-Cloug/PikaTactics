import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { StrategyLibrary } from '@/features/strategies/strategy-library';
import { enterLocale } from '@/i18n/locale';
import { loadLibrary } from '@/lib/strategies-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.modules');
  return { title: t('playbook') };
}

export default async function PlaybookPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ space?: string | string[] }>;
}) {
  await enterLocale(params);
  const [t, { spaces, maps }, query] = await Promise.all([
    getTranslations('playbook'),
    loadLibrary(),
    searchParams,
  ]);
  const initialSpace = typeof query.space === 'string' ? query.space : 'personal';
  return (
    <PageContainer>
      <PageHeader eyebrow={t('eyebrow')} title={t('title')} lead={t('lead')} />
      <StrategyLibrary
        spaces={spaces.map((space) => ({
          key: space.key,
          kind: space.kind,
          team: space.team
            ? { slug: space.team.slug, name: space.team.name, tag: space.team.tag }
            : null,
          canCreate: space.canCreate,
          canShare:
            space.kind === 'personal' ||
            Boolean(space.team?.myPermissions.includes('team.community.publish')),
          strategies: space.strategies,
          playbooks: space.playbooks,
        }))}
        maps={maps}
        initialSpace={initialSpace}
        now={new Date().toISOString()}
      />
    </PageContainer>
  );
}
