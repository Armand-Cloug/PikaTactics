'use client';

import { API_ERROR_CODES, type ApiErrorCode } from '@pika-tactics/types';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { ApiClientError } from '@/lib/api-client';

/** Traduit une erreur d'appel API en message utilisateur (jamais de détail technique). */
export function useErrorMessage() {
  const t = useTranslations('errors');
  return useCallback(
    (error: unknown): string => {
      if (error instanceof ApiClientError) {
        if (error.status === 0) return t('network');
        const code = error.payload?.code;
        if (code && (API_ERROR_CODES as readonly string[]).includes(code)) {
          const key = code as Exclude<
            ApiErrorCode,
            'BAD_REQUEST' | 'ACCOUNT_BANNED' | 'AUTH_FAILED'
          >;
          if (t.has(key)) return t(key);
        }
      }
      return t('generic');
    },
    [t],
  );
}
