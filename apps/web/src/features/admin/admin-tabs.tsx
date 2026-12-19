'use client';

import type { PlatformPermission } from '@pika-tactics/types';
import { cn } from '@pika-tactics/ui';
import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';

const TABS = [
  { key: 'overview', href: '/admin', requires: 'admin.access' },
  { key: 'users', href: '/admin/users', requires: 'admin.users.read' },
  { key: 'audit', href: '/admin/audit', requires: 'admin.audit.read' },
  { key: 'maps', href: '/admin/maps', requires: 'admin.referential.manage' },
  { key: 'economy', href: '/admin/economy', requires: 'admin.referential.manage' },
  { key: 'leetify', href: '/admin/leetify', requires: 'admin.integrations.manage' },
  { key: 'moderation', href: '/admin/moderation', requires: 'moderation.reports.manage' },
] as const;

export function AdminTabs({ permissions }: { permissions: PlatformPermission[] }) {
  const t = useTranslations('admin.tabs');
  const pathname = usePathname();
  return (
    <nav aria-label={t('overview')} className="flex gap-1 overflow-x-auto border-b border-line">
      {TABS.filter((tab) => permissions.includes(tab.requires)).map((tab) => {
        const active =
          pathname === tab.href || (tab.href !== '/admin' && pathname.startsWith(`${tab.href}/`));
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              '-mb-px whitespace-nowrap border-b-2 px-3 py-2 font-display text-sm font-bold uppercase tracking-wider transition-colors',
              active ? 'border-accent text-fg' : 'border-transparent text-fg-2 hover:text-fg',
            )}
          >
            {t(tab.key)}
          </Link>
        );
      })}
    </nav>
  );
}
