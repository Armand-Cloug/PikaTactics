'use client';

import {
  Avatar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pika-tactics/ui';
import { ChevronDown, LogOut, Settings } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useTransition } from 'react';
import { apiFetch } from '@/lib/api-client';
import { useRouter } from '@/i18n/navigation';

export function UserMenu({
  name,
  avatarUrl,
  steamId64,
}: {
  name: string;
  avatarUrl: string | null;
  steamId64: string;
}) {
  const t = useTranslations('nav');
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function signOut() {
    startTransition(async () => {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => undefined);
      router.replace('/login');
      router.refresh();
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="inline-flex h-9 max-w-56 items-center gap-2 rounded-md border border-transparent px-1.5 text-sm text-fg hover:bg-raised data-[state=open]:bg-raised"
        aria-label={t('account')}
      >
        <Avatar src={avatarUrl} name={name} size={28} />
        <span className="hidden truncate font-medium sm:inline">{name}</span>
        <ChevronDown className="size-4 text-fg-2" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>
          <span className="block truncate font-medium text-fg">{name}</span>
          <span className="font-mono text-[0.6875rem]">{steamId64}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push('/settings')}>
          <Settings aria-hidden />
          {t('settings')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={signOut} disabled={pending} danger>
          <LogOut aria-hidden />
          {t('signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
