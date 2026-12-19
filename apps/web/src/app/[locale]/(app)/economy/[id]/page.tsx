import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { ScenarioEditor } from '@/features/economy/scenario-editor';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import {
  loadActiveRules,
  loadRuleSet,
  loadScenario,
  loadScopeStrategies,
} from '@/lib/economy-server';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const scenario = await loadScenario(id);
  return { title: scenario.title };
}

export default async function ScenarioPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  await enterLocale(params);
  const { id } = await params;
  const [t, scenario, activeRuleSet] = await Promise.all([
    getTranslations('economy'),
    loadScenario(id),
    loadActiveRules(),
  ]);
  const [ruleSet, strategies] = await Promise.all([
    activeRuleSet?.id === scenario.ruleSet.id ? activeRuleSet : loadRuleSet(scenario.ruleSet.id),
    scenario.permissions.edit ? loadScopeStrategies(scenario.scope) : Promise.resolve([]),
  ]);
  const back =
    scenario.scope.type === 'team' ? `/economy?space=team:${scenario.scope.slug}` : '/economy';
  return (
    <PageContainer>
      <PageHeader
        eyebrow={
          <Link href={back} className="hover:text-fg">
            {t('eyebrow')}
          </Link>
        }
        title={scenario.title}
      />
      <ScenarioEditor
        scenario={scenario}
        ruleSet={ruleSet}
        activeRuleSet={activeRuleSet}
        strategies={strategies}
      />
    </PageContainer>
  );
}
