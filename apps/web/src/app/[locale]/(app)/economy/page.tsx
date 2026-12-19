import { Callout } from '@pika-tactics/ui';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { ScenarioLibrary } from '@/features/economy/scenario-library';
import { enterLocale } from '@/i18n/locale';
import { loadActiveRules, loadEconomySpaces, loadScenarios } from '@/lib/economy-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.modules');
  return { title: t('economy') };
}

export default async function EconomyPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ space?: string | string[] }>;
}) {
  await enterLocale(params);
  const [t, format, spaces, ruleSet, query] = await Promise.all([
    getTranslations('economy'),
    getFormatter(),
    loadEconomySpaces(),
    loadActiveRules(),
    searchParams,
  ]);
  const requested = typeof query.space === 'string' ? query.space : 'personal';
  const initial = spaces.find((space) => space.key === requested) ?? spaces[0];
  const scenarios = initial ? await loadScenarios(initial.url) : [];
  return (
    <PageContainer>
      <PageHeader eyebrow={t('eyebrow')} title={t('title')} lead={t('lead')} />
      {ruleSet ? (
        <p className="font-mono text-xs text-fg-2">
          {t('rulesBanner', {
            version: ruleSet.version,
            build: ruleSet.gameBuild ?? '—',
            date: ruleSet.extractedAt
              ? format.dateTime(new Date(ruleSet.extractedAt), { dateStyle: 'medium' })
              : '—',
          })}
        </p>
      ) : (
        <Callout tone="warning" title={t('noRulesTitle')}>
          {t('noRulesText')}
        </Callout>
      )}
      <ScenarioLibrary
        spaces={spaces.map((space) => ({ ...space, label: space.label ?? t('personal') }))}
        initialSpace={initial?.key ?? 'personal'}
        initialScenarios={scenarios}
        hasRules={ruleSet !== null}
      />
    </PageContainer>
  );
}
