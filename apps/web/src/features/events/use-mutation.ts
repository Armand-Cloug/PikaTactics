'use client';

import { useCallback, useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';

/**
 * Mutation suivie d'un rafraîchissement des composants serveur. `onError`
 * peut fournir un message dédié (sinon : message générique traduit).
 */
export function useMutation() {
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    (
      action: () => Promise<unknown>,
      options: { onDone?: () => void; onError?: (caught: unknown) => string | null } = {},
    ) => {
      setError(null);
      startTransition(async () => {
        try {
          await action();
          options.onDone?.();
          router.refresh();
        } catch (caught) {
          setError(options.onError?.(caught) ?? toMessage(caught));
        }
      });
    },
    [router, toMessage],
  );

  return { pending, error, setError, run };
}
