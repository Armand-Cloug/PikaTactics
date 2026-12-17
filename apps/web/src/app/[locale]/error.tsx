'use client';

import { Button, Callout } from '@pika-tactics/ui';
import { useTranslations } from 'next-intl';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations();
  return (
    <main className="grid min-h-[60dvh] place-items-center px-4">
      <div className="w-full max-w-md space-y-4">
        <h1 className="font-display text-3xl font-bold uppercase tracking-wide">
          {t('errors.errorTitle')}
        </h1>
        <Callout tone="danger" role="alert">
          {t('errors.network')}
          {error.digest ? (
            <span className="mt-1 block font-mono text-xs">
              {t('common.requestId', { id: error.digest })}
            </span>
          ) : null}
        </Callout>
        <Button variant="primary" onClick={reset}>
          {t('common.retry')}
        </Button>
      </div>
    </main>
  );
}
