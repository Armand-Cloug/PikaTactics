import { cn } from '@pika-tactics/ui';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

/** Onglets du Community Hub (les onglets personnels exigent une session). */
export function CommunityNav({
  current,
  authenticated,
}: {
  current: 'catalogue' | 'mine';
  authenticated: boolean;
}) {
  const t = useTranslations('community.nav');
  const tabs = [
    { key: 'catalogue' as const, href: '/community' },
    ...(authenticated ? [{ key: 'mine' as const, href: '/community/mine' }] : []),
  ];
  return (
    <nav aria-label={t('label')} className="flex gap-1 border-b border-line">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={current === tab.key ? 'page' : undefined}
          className={cn(
            '-mb-px whitespace-nowrap border-b-2 px-3 py-2 font-display text-sm font-bold uppercase tracking-wider transition-colors',
            current === tab.key
              ? 'border-accent text-fg'
              : 'border-transparent text-fg-2 hover:text-fg',
          )}
        >
          {t(tab.key)}
        </Link>
      ))}
    </nav>
  );
}
