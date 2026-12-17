'use client';

import { LOCALES, type Locale } from '@pika-tactics/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  cn,
} from '@pika-tactics/ui';
import { Check, Languages } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useTransition } from 'react';
import { apiFetch } from '@/lib/api-client';
import { usePathname, useRouter } from '@/i18n/navigation';

/**
 * Changement de langue : met à jour l'URL (cookie NEXT_LOCALE posé par
 * next-intl) et, si l'utilisateur est connecté, sa préférence côté serveur.
 */
export function LocaleSwitcher({ persist, className }: { persist?: boolean; className?: string }) {
  const t = useTranslations('locale');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  function select(next: Locale) {
    if (next === locale) return;
    startTransition(async () => {
      if (persist)
        await apiFetch('/api/v1/users/me/preferences', {
          method: 'PATCH',
          json: { locale: next },
        }).catch(() => undefined);
      const query = searchParams.toString();
      router.replace(`${pathname}${query ? `?${query}` : ''}`, { locale: next });
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t('switchTo')}
        disabled={pending}
        className={cn(
          'inline-flex h-9 items-center gap-1.5 rounded-md border border-transparent px-2 font-display text-sm font-bold uppercase tracking-wider text-fg-2 hover:bg-raised hover:text-fg data-[state=open]:bg-raised',
          className,
        )}
      >
        <Languages className="size-4" aria-hidden />
        {locale}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {LOCALES.map((option) => (
          <DropdownMenuItem key={option} onSelect={() => select(option)} lang={option}>
            <Check
              className={cn('size-4', option === locale ? 'opacity-100' : 'opacity-0')}
              aria-hidden
            />
            {t(option)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
