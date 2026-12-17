import { Button } from '@pika-tactics/ui';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { CurrentUser } from '@/lib/api-types';
import { LocaleSwitcher } from '../navigation/locale-switcher';
import { Brand } from './brand';

export async function PublicHeader({ user }: { user: CurrentUser | null }) {
  const t = await getTranslations('nav');
  return (
    <header className="border-b border-line">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="rounded-sm">
          <Brand />
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <LocaleSwitcher />
          {user ? (
            <Button asChild variant="secondary" size="sm">
              <Link href="/dashboard">{t('modules.dashboard')}</Link>
            </Button>
          ) : (
            <Button asChild variant="primary" size="sm">
              <Link href="/login">{t('signIn')}</Link>
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
