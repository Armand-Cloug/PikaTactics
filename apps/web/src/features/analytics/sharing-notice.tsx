import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

/** Consentement de partage : donnée propre à Pika Tactics, distincte des données Leetify. */
export function SharingNotice({ enabled }: { enabled: boolean }) {
  const t = useTranslations('analytics.sharing');
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-line bg-panel px-3 py-2 text-sm text-fg-2">
      <span className="font-display text-xs font-bold uppercase tracking-[0.1em] text-fg-3">
        {t('pikaData')}
      </span>
      <span>{enabled ? t('enabled') : t('disabled')}</span>
      <Link href="/settings" className="font-medium text-accent hover:underline">
        {t('change')}
      </Link>
    </p>
  );
}
