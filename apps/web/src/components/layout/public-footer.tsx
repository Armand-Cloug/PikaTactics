import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

export async function PublicFooter({ version }: { version: string }) {
  const t = await getTranslations('footer');
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-xs text-fg-3 sm:px-6 lg:px-8">
        <p>{t('notAffiliated')}</p>
        <p className="flex items-center gap-3">
          <Link href="/privacy" className="hover:text-fg-2">
            {t('privacy')}
          </Link>
          <span className="font-mono">{t('version', { version })}</span>
        </p>
      </div>
    </footer>
  );
}
