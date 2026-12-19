'use client';

import {
  Badge,
  Button,
  Callout,
  Panel,
  PanelBody,
  PanelHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '@pika-tactics/ui';
import { KeyRound, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { LEETIFY_DEVELOPER } from '@/features/analytics/leetify-links';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import { LEETIFY_USAGE_COUNTERS, type LeetifyAdminStatus } from '@/lib/api-types';

const LAST_ERRORS = [
  'LEETIFY_RATE_LIMITED',
  'LEETIFY_UNAUTHORIZED',
  'LEETIFY_UNAVAILABLE',
  'LEETIFY_INVALID_RESPONSE',
] as const;
type LastError = (typeof LAST_ERRORS)[number];
const isLastError = (value: string): value is LastError =>
  (LAST_ERRORS as readonly string[]).includes(value);

/**
 * Suivi de l'intégration Leetify : configuration, budget, compteurs d'usage
 * (propres à Pika Tactics), vérification de la clé et purge du cache.
 */
export function LeetifyAdminPanel({ initial }: { initial: LeetifyAdminStatus }) {
  const t = useTranslations('adminLeetify');
  const format = useFormatter();
  const toMessage = useErrorMessage();
  const router = useRouter();
  const status = initial;
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function run(action: 'validate' | 'purge') {
    setMessage(null);
    startTransition(async () => {
      try {
        if (action === 'validate') {
          const result = await apiFetch<{ valid: boolean }>('/api/v1/admin/leetify/validate', {
            method: 'POST',
          });
          setMessage(
            result.valid
              ? { tone: 'success', text: t('keyValid') }
              : { tone: 'danger', text: t('keyInvalid') },
          );
        } else {
          const result = await apiFetch<{ deleted: number }>('/api/v1/admin/leetify/cache/purge', {
            method: 'POST',
          });
          setMessage({ tone: 'success', text: t('purged', { count: result.deleted }) });
        }
        router.refresh();
      } catch (caught) {
        setMessage({ tone: 'danger', text: toMessage(caught) });
      }
    });
  }

  const date = (value: string) =>
    format.dateTime(new Date(value), { dateStyle: 'short', timeStyle: 'medium' });

  return (
    <div className="grid grid-cols-1 gap-4" aria-busy={pending}>
      <Panel aria-label={t('configTitle')}>
        <PanelHeader
          title={t('configTitle')}
          titleAs="h3"
          actions={
            <Badge tone={status.configured ? 'success' : 'neutral'}>
              {status.configured ? t('configured') : t('notConfigured')}
            </Badge>
          }
        />
        <PanelBody className="space-y-4">
          {!status.configured ? (
            <Callout tone="info" title={t('howToTitle')}>
              {t('howTo')}{' '}
              <a
                href={LEETIFY_DEVELOPER}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium underline"
              >
                {LEETIFY_DEVELOPER}
              </a>
            </Callout>
          ) : null}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-fg-2">{t('host')}</dt>
            <dd className="font-mono">{status.limits.host}</dd>
            <dt className="text-fg-2">{t('budget')}</dt>
            <dd className="font-mono">
              {t('budgetValue', {
                minuteUsed: status.budget.minuteUsed,
                perMinute: status.limits.perMinute,
                dayUsed: status.budget.dayUsed,
                perDay: status.limits.perDay,
              })}
            </dd>
            <dt className="text-fg-2">{t('cacheTtl')}</dt>
            <dd className="font-mono">
              {t('cacheTtlValue', {
                profile: Math.round(status.limits.profileTtlSeconds / 60),
                match: Math.round(status.limits.matchTtlSeconds / 60),
              })}
            </dd>
            <dt className="text-fg-2">{t('timeout')}</dt>
            <dd className="font-mono">{t('timeoutValue', { ms: status.limits.timeoutMs })}</dd>
            <dt className="text-fg-2">{t('cachedEntries')}</dt>
            <dd className="font-mono">{status.cachedEntries}</dd>
            <dt className="text-fg-2">{t('cooldown')}</dt>
            <dd className="font-mono">
              {status.cooldownUntil ? date(status.cooldownUntil) : t('none')}
            </dd>
            <dt className="text-fg-2">{t('breaker')}</dt>
            <dd className="font-mono">
              {status.breakerOpenUntil ? date(status.breakerOpenUntil) : t('none')}
            </dd>
            <dt className="text-fg-2">{t('lastError')}</dt>
            <dd className="font-mono">
              {status.lastError
                ? t('lastErrorValue', {
                    reason: isLastError(status.lastError.reason)
                      ? t(`errors.${status.lastError.reason}`)
                      : status.lastError.reason,
                    status: status.lastError.status ?? '—',
                    at: date(status.lastError.at),
                  })
                : t('none')}
            </dd>
          </dl>
          <p className="text-xs text-fg-3">{t('privacyNote')}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => run('validate')}
              disabled={pending || !status.configured}
            >
              <KeyRound aria-hidden />
              {t('validate')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => run('purge')} disabled={pending}>
              <Trash2 aria-hidden />
              {t('purge')}
            </Button>
          </div>
          <div role="status" aria-live="polite">
            {message ? <Callout tone={message.tone}>{message.text}</Callout> : null}
          </div>
        </PanelBody>
      </Panel>

      <Panel aria-label={t('usageTitle')}>
        <PanelHeader title={t('usageTitle')} titleAs="h3" />
        <PanelBody className="space-y-3">
          <p className="text-xs text-fg-3">{t('usageNote')}</p>
          <Table aria-label={t('usageTitle')}>
            <THead>
              <tr>
                <TH>{t('day')}</TH>
                {LEETIFY_USAGE_COUNTERS.map((counter) => (
                  <TH key={counter} className="text-right">
                    {t(`counters.${counter}`)}
                  </TH>
                ))}
              </tr>
            </THead>
            <TBody>
              {status.usage.map((day) => (
                <TR key={day.day}>
                  <TD className="whitespace-nowrap font-mono text-xs">{day.day}</TD>
                  {LEETIFY_USAGE_COUNTERS.map((counter) => (
                    <TD key={counter} className="text-right font-mono">
                      {day[counter]}
                    </TD>
                  ))}
                </TR>
              ))}
            </TBody>
          </Table>
        </PanelBody>
      </Panel>
    </div>
  );
}
