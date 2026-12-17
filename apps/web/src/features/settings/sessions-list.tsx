'use client';

import { Badge, Button, Callout } from '@pika-tactics/ui';
import { MonitorSmartphone } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { SessionView } from '@/lib/api-types';

/** Résumé lisible du User-Agent (navigateur et système), sans bibliothèque tierce. */
function describeAgent(agent: string | null): string | null {
  if (!agent) return null;
  const browser = /Edg\//.test(agent)
    ? 'Edge'
    : /Firefox\//.test(agent)
      ? 'Firefox'
      : /Chrome\//.test(agent)
        ? 'Chrome'
        : /Safari\//.test(agent)
          ? 'Safari'
          : null;
  const os = /Windows/.test(agent)
    ? 'Windows'
    : /Android/.test(agent)
      ? 'Android'
      : /iPhone|iPad/.test(agent)
        ? 'iOS'
        : /Mac OS X/.test(agent)
          ? 'macOS'
          : /Linux/.test(agent)
            ? 'Linux'
            : null;
  return [browser, os].filter(Boolean).join(' · ') || agent.slice(0, 60);
}

export function SessionsList({ sessions }: { sessions: SessionView[] }) {
  const t = useTranslations('settings');
  const format = useFormatter();
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function act(path: string, method: 'DELETE' | 'POST', current = false) {
    setError(null);
    startTransition(async () => {
      try {
        await apiFetch(path, { method });
        if (current) router.replace('/login');
        router.refresh();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  const date = (value: string) =>
    format.dateTime(new Date(value), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="space-y-3">
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
      <ul className="divide-y divide-line rounded-md border border-line">
        {sessions.map((session) => (
          <li key={session.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <MonitorSmartphone className="size-5 shrink-0 text-fg-3" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {describeAgent(session.userAgent) ?? t('unknownDevice')}
                {session.current ? <Badge tone="success">{t('currentSession')}</Badge> : null}
              </p>
              <p className="text-xs text-fg-2">
                {t('lastSeen', { date: date(session.lastSeenAt) })} ·{' '}
                {t('created', { date: date(session.createdAt) })}
              </p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => act(`/api/v1/auth/sessions/${session.id}`, 'DELETE', session.current)}
            >
              {t('revoke')}
            </Button>
          </li>
        ))}
      </ul>
      {sessions.length > 1 ? (
        <Button
          variant="outline"
          size="sm"
          loading={pending}
          onClick={() => act('/api/v1/auth/sessions/revoke-others', 'POST')}
        >
          {t('revokeOthers')}
        </Button>
      ) : null}
    </div>
  );
}
