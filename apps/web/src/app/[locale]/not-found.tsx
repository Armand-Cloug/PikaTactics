import { Button } from '@pika-tactics/ui';
import { useTranslations } from 'next-intl';
import { Brand } from '@/components/layout/brand';
import { Link } from '@/i18n/navigation';

export default function NotFound() {
  const t = useTranslations('errors');
  return (
    <main className="tactical-grid grid min-h-dvh place-items-center px-4">
      <div className="max-w-md text-center">
        <Brand className="mb-8" />
        <p className="font-display text-7xl font-extrabold text-line-strong">404</p>
        <h1 className="mt-2 font-display text-3xl font-bold uppercase tracking-wide">
          {t('notFoundTitle')}
        </h1>
        <p className="mt-2 text-sm text-fg-2">{t('notFoundText')}</p>
        <Button asChild variant="primary" className="mt-6">
          <Link href="/">{t('backHome')}</Link>
        </Button>
      </div>
    </main>
  );
}
