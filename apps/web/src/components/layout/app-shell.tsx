'use client';

import type { PlatformPermission } from '@pika-tactics/types';
import { cn } from '@pika-tactics/ui';
import { Menu, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from '@/i18n/navigation';
import { LocaleSwitcher } from '../navigation/locale-switcher';
import { SidebarNav } from '../navigation/sidebar-nav';
import { UserMenu } from '../navigation/user-menu';
import { Brand } from './brand';

interface ShellUser {
  name: string;
  avatarUrl: string | null;
  steamId64: string;
  permissions: PlatformPermission[];
}

/**
 * Coque de l'espace connecté : barre latérale repliable (tiroir sur mobile),
 * barre supérieure avec langue et compte.
 */
export function AppShell({
  user,
  version,
  children,
}: {
  user: ShellUser;
  version: string;
  children: ReactNode;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="flex min-h-dvh bg-bg">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-accent-fg"
      >
        {t('common.skipToContent')}
      </a>

      {open ? (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setOpen(false)}
          aria-hidden
        />
      ) : null}

      <aside
        id="app-sidebar"
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-line bg-bg-2 transition-transform duration-200 lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
          <Link href="/dashboard" className="rounded-sm">
            <Brand />
          </Link>
          <button
            type="button"
            className="grid size-8 place-items-center rounded-md text-fg-2 hover:bg-raised hover:text-fg lg:hidden"
            onClick={() => setOpen(false)}
            aria-label={t('nav.closeMenu')}
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <SidebarNav permissions={user.permissions} onNavigate={() => setOpen(false)} />
        </div>
        <div className="border-t border-line px-4 py-3 text-[0.6875rem] text-fg-3">
          <span className="font-mono">{t('footer.version', { version })}</span>
          <span className="mx-1.5">·</span>
          <Link href="/privacy" className="hover:text-fg-2">
            {t('footer.privacy')}
          </Link>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-bg/95 px-3 backdrop-blur-sm sm:px-5">
          <button
            type="button"
            className="grid size-9 place-items-center rounded-md text-fg-2 hover:bg-raised hover:text-fg lg:hidden"
            onClick={() => setOpen(true)}
            aria-label={t('nav.openMenu')}
            aria-expanded={open}
            aria-controls="app-sidebar"
          >
            <Menu className="size-5" aria-hidden />
          </button>
          <Link href="/dashboard" className="lg:hidden">
            <Brand compact />
          </Link>
          <div className="ml-auto flex items-center gap-1">
            <LocaleSwitcher persist />
            <UserMenu name={user.name} avatarUrl={user.avatarUrl} steamId64={user.steamId64} />
          </div>
        </header>
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 focus:outline-none">
          {children}
        </main>
      </div>
    </div>
  );
}
