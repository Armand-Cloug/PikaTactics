'use client';

import type { PlatformPermission } from '@pika-tactics/types';
import { cn } from '@pika-tactics/ui';
import { Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { MODULE_GROUPS, visibleModules } from '@/lib/modules';
import { ModuleIcon } from './module-icon';

/**
 * Navigation principale groupée. Les modules non livrés sont affichés comme
 * tels (version prévue), sans lien : aucune fausse fonctionnalité.
 */
export function SidebarNav({
  permissions,
  onNavigate,
}: {
  permissions: PlatformPermission[];
  onNavigate?: () => void;
}) {
  const t = useTranslations('nav');
  const pathname = usePathname();
  const modules = visibleModules(permissions);

  return (
    <nav aria-label={t('primary')} className="flex flex-col gap-5 px-3 py-4">
      {MODULE_GROUPS.map((group) => {
        const items = modules.filter((module) => module.group === group);
        if (items.length === 0) return null;
        return (
          <div key={group}>
            <p className="px-2 pb-1.5 font-display text-[0.6875rem] font-bold uppercase tracking-[0.18em] text-fg-3">
              {t(`groups.${group}`)}
            </p>
            <ul className="grid gap-0.5">
              {items.map((module) => {
                const label = t(`modules.${module.key}`);
                if (!module.href) {
                  return (
                    <li key={module.key}>
                      <span
                        className="flex h-9 cursor-default items-center gap-2.5 rounded-md px-2 text-sm text-fg-3"
                        aria-disabled="true"
                      >
                        <ModuleIcon module={module.key} className="size-4 shrink-0" />
                        <span className="truncate">{label}</span>
                        <span className="ml-auto inline-flex items-center gap-1 font-mono text-[0.625rem] text-fg-3">
                          <Lock className="size-3" aria-hidden />
                          {module.plannedFor}
                        </span>
                      </span>
                    </li>
                  );
                }
                const active = pathname === module.href || pathname.startsWith(`${module.href}/`);
                return (
                  <li key={module.key}>
                    <Link
                      href={module.href}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'relative flex h-9 items-center gap-2.5 rounded-md px-2 text-sm font-medium transition-colors',
                        active ? 'bg-raised text-fg' : 'text-fg-2 hover:bg-raised/60 hover:text-fg',
                      )}
                    >
                      {active ? (
                        <span
                          aria-hidden
                          className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-accent"
                        />
                      ) : null}
                      <ModuleIcon
                        module={module.key}
                        className={cn('size-4 shrink-0', active && 'text-accent')}
                      />
                      <span className="truncate">{label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
