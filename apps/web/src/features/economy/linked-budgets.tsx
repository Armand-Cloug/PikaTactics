'use client';

import { Badge, SideBadge } from '@pika-tactics/ui';
import { Coins } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { EconomyScenarioSummary } from '@/lib/api-types';

type Scope = { type: 'team'; slug: string } | { type: 'personal' };

/** Scénarios d'achat associés à une stratégie (affichés dans ses détails). */
export function LinkedBudgets({ strategyId, scope }: { strategyId: string; scope: Scope }) {
  const t = useTranslations('economy.linked');
  const [state, setState] = useState<
    | { status: 'loading' }
    | { status: 'error' }
    | { status: 'ready'; scenarios: EconomyScenarioSummary[] }
  >({ status: 'loading' });
  const base =
    scope.type === 'team'
      ? `/api/v1/teams/${encodeURIComponent(scope.slug)}/economy-scenarios`
      : '/api/v1/users/me/economy-scenarios';
  const space = scope.type === 'team' ? `team:${scope.slug}` : 'personal';

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ scenarios: EconomyScenarioSummary[] }>(
      `${base}?strategyId=${encodeURIComponent(strategyId)}`,
    )
      .then((response) => {
        if (!cancelled) setState({ status: 'ready', scenarios: response.scenarios });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [base, strategyId]);

  return (
    <section
      aria-labelledby={`budgets-${strategyId}`}
      className="grid gap-2 border-t border-line pt-3"
    >
      <h3
        id={`budgets-${strategyId}`}
        className="flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wider text-fg-2"
      >
        <Coins aria-hidden className="size-4" />
        {t('title')}
      </h3>
      {state.status === 'loading' ? <p className="text-xs text-fg-3">{t('loading')}</p> : null}
      {state.status === 'error' ? <p className="text-xs text-fg-3">{t('error')}</p> : null}
      {state.status === 'ready' && state.scenarios.length === 0 ? (
        <p className="text-xs text-fg-3">{t('empty')}</p>
      ) : null}
      {state.status === 'ready' && state.scenarios.length > 0 ? (
        <ul className="grid gap-1">
          {state.scenarios.map((scenario) => (
            <li key={scenario.id} className="flex items-center gap-2 text-sm">
              <SideBadge side={scenario.side} />
              <Link
                href={`/economy/${scenario.id}`}
                className="truncate text-accent hover:underline"
              >
                {scenario.title}
              </Link>
              <Badge className="ml-auto">{t('round', { round: scenario.round })}</Badge>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-xs text-fg-3">
        {t('hint')}{' '}
        <Link
          href={`/economy?space=${encodeURIComponent(space)}`}
          className="text-accent hover:underline"
        >
          {t('open')}
        </Link>
      </p>
    </section>
  );
}
