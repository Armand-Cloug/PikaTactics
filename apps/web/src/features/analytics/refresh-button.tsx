'use client';

import { Button } from '@pika-tactics/ui';
import { RefreshCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { ApiClientError, apiFetch } from '@/lib/api-client';

/** Rafraîchissement manuel de son propre profil (délai minimal imposé par l'API). */
export function RefreshButton() {
  const t = useTranslations('analytics');
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function refresh() {
    setMessage(null);
    startTransition(async () => {
      try {
        await apiFetch('/api/v1/analytics/me/refresh', { method: 'POST' });
        router.refresh();
      } catch (caught) {
        if (caught instanceof ApiClientError && caught.status === 429) {
          const seconds = (caught.payload?.details as { retryAfterSeconds?: unknown } | undefined)
            ?.retryAfterSeconds;
          setMessage(
            t('refreshTooSoon', {
              minutes: typeof seconds === 'number' ? Math.max(1, Math.ceil(seconds / 60)) : 5,
            }),
          );
        } else setMessage(toMessage(caught));
      }
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="secondary" size="sm" onClick={refresh} disabled={pending}>
        <RefreshCw className={pending ? 'motion-safe:animate-spin' : undefined} aria-hidden />
        {t('refresh')}
      </Button>
      <p role="status" aria-live="polite" className="text-xs text-fg-2">
        {message}
      </p>
    </div>
  );
}
