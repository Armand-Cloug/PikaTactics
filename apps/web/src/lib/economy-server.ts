import 'server-only';
import { idSchema } from '@pika-tactics/validation';
import { notFound } from 'next/navigation';
import { ApiRequestError, apiServerFetch } from './api-server';
import type {
  EconomyScenarioDetail,
  EconomyScenarioSummary,
  RuleSetDetail,
  StrategySummary,
  TeamSummary,
} from './api-types';

export interface EconomySpaceInfo {
  key: string;
  label: string | null;
  url: string;
  teamSlug: string | null;
  canCreate: boolean;
}

/** Espaces de l'Economy Manager : personnel + chaque équipe lisible (droits appliqués par l'API). */
export async function loadEconomySpaces(): Promise<EconomySpaceInfo[]> {
  const { teams } = await apiServerFetch<{ teams: TeamSummary[] }>('/api/v1/teams');
  return [
    {
      key: 'personal',
      label: null,
      url: '/api/v1/users/me/economy-scenarios',
      teamSlug: null,
      canCreate: true,
    },
    ...teams
      .filter((team) => team.myPermissions.includes('team.strategies.view'))
      .map((team) => ({
        key: `team:${team.slug}`,
        label: team.name,
        url: `/api/v1/teams/${encodeURIComponent(team.slug)}/economy-scenarios`,
        teamSlug: team.slug,
        canCreate: team.myPermissions.includes('team.strategies.edit'),
      })),
  ];
}

export async function loadScenarios(url: string): Promise<EconomyScenarioSummary[]> {
  return (await apiServerFetch<{ scenarios: EconomyScenarioSummary[] }>(url)).scenarios;
}

export async function loadActiveRules(): Promise<RuleSetDetail | null> {
  return (await apiServerFetch<{ ruleSet: RuleSetDetail | null }>('/api/v1/economy/rules')).ruleSet;
}

export async function loadRuleSet(id: string): Promise<RuleSetDetail> {
  return apiServerFetch<RuleSetDetail>(`/api/v1/economy/rule-sets/${encodeURIComponent(id)}`);
}

export async function loadScenario(id: string): Promise<EconomyScenarioDetail> {
  if (!idSchema.safeParse(id).success) notFound();
  try {
    return await apiServerFetch<EconomyScenarioDetail>(
      `/api/v1/economy-scenarios/${encodeURIComponent(id)}`,
    );
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 400)) {
      notFound();
    }
    throw error;
  }
}

/** Stratégies du même espace que le scénario (association d'un budget à une stratégie). */
export async function loadScopeStrategies(
  scope: EconomyScenarioSummary['scope'],
): Promise<StrategySummary[]> {
  const url =
    scope.type === 'team'
      ? `/api/v1/teams/${encodeURIComponent(scope.slug)}/strategies`
      : '/api/v1/users/me/strategies';
  return (await apiServerFetch<{ strategies: StrategySummary[] }>(url)).strategies;
}
