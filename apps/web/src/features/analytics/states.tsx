import { Callout, EmptyState } from '@pika-tactics/ui';
import { ChartLine } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { AnalyticsFailure } from '@/lib/analytics-server';
import { LEETIFY_HOME } from './leetify-links';

const REASONS = [
  'LEETIFY_RATE_LIMITED',
  'LEETIFY_BUDGET_EXHAUSTED',
  'LEETIFY_UNAUTHORIZED',
  'LEETIFY_UNAVAILABLE',
  'LEETIFY_INVALID_RESPONSE',
  'RATE_LIMITED',
] as const;
type Reason = (typeof REASONS)[number];
const isReason = (value: string): value is Reason => (REASONS as readonly string[]).includes(value);

/**
 * États sans donnée : intégration non configurée, aucune donnée Leetify,
 * indisponibilité. Aucune statistique n'est simulée.
 */
export function AnalyticsStateView({
  state,
  self = true,
  isAdmin = false,
}: {
  state: AnalyticsFailure;
  self?: boolean;
  isAdmin?: boolean;
}) {
  const t = useTranslations('analytics.states');
  if (state.state === 'not_configured') {
    return (
      <EmptyState
        icon={<ChartLine />}
        title={t('notConfiguredTitle')}
        description={isAdmin ? t('notConfiguredAdmin') : t('notConfiguredText')}
        action={
          isAdmin ? (
            <Link href="/admin/leetify" className="text-sm font-medium text-accent underline">
              {t('openAdmin')}
            </Link>
          ) : null
        }
      />
    );
  }
  if (state.state === 'no_data') {
    return (
      <EmptyState
        icon={<ChartLine />}
        title={self ? t('noDataSelfTitle') : t('noDataOtherTitle')}
        description={self ? t('noDataSelfText') : t('noDataOtherText')}
        action={
          self ? (
            <a
              href={LEETIFY_HOME}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-bold text-leetify underline underline-offset-2"
            >
              {t('openLeetify')}
            </a>
          ) : null
        }
      />
    );
  }
  const reason = isReason(state.reason) ? state.reason : 'LEETIFY_UNAVAILABLE';
  return (
    <Callout tone="warning" title={t('unavailableTitle')} role="status">
      {t(`reasons.${reason}`)}
      {state.retryAfterSeconds
        ? ` ${t('retryIn', { minutes: Math.max(1, Math.ceil(state.retryAfterSeconds / 60)) })}`
        : null}
    </Callout>
  );
}
