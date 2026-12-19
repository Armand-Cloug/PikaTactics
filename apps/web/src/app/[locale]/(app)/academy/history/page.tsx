import { Badge, Button, EmptyState } from '@pika-tactics/ui';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { loadHistory } from '@/lib/academy-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('academy.history');
  return { title: t('title') };
}

export default async function HistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  await enterLocale(params);
  const requested = Number((await searchParams).page ?? '1');
  const page = Number.isInteger(requested) && requested >= 1 && requested <= 500 ? requested : 1;
  const [t, ta, format, history] = await Promise.all([
    getTranslations('academy.history'),
    getTranslations('academy'),
    getFormatter(),
    loadHistory(page),
  ]);
  const pages = Math.max(1, Math.ceil(history.total / history.pageSize));
  return (
    <PageContainer>
      <PageHeader
        eyebrow={
          <Link href="/academy" className="hover:text-fg">
            {ta('title')}
          </Link>
        }
        title={t('title')}
        lead={t('lead')}
      />
      {history.attempts.length === 0 ? (
        <EmptyState title={t('emptyTitle')} description={t('emptyText')} />
      ) : (
        <div className="overflow-x-auto rounded-md border border-line">
          <table className="w-full text-sm">
            <thead className="bg-bg-2 text-left text-xs uppercase tracking-wide text-fg-3">
              <tr>
                <th scope="col" className="px-3 py-2">
                  {t('date')}
                </th>
                <th scope="col" className="px-3 py-2">
                  {t('exercise')}
                </th>
                <th scope="col" className="px-3 py-2">
                  {t('theme')}
                </th>
                <th scope="col" className="px-3 py-2">
                  {t('score')}
                </th>
              </tr>
            </thead>
            <tbody>
              {history.attempts.map((attempt) => (
                <tr key={attempt.id} className="border-t border-line">
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-fg-2">
                    {format.dateTime(new Date(attempt.startedAt), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </td>
                  <td className="px-3 py-2">
                    <Link
                      href={`/academy/attempts/${attempt.id}`}
                      className="text-accent hover:underline"
                    >
                      {attempt.title}
                    </Link>{' '}
                    <Badge>{ta(`mode.${attempt.mode}`)}</Badge>
                    {attempt.completedAt ? null : <Badge tone="accent">{t('inProgress')}</Badge>}
                  </td>
                  <td className="px-3 py-2 text-fg-2">
                    {ta(`theme.${attempt.theme}`)} · {ta(`difficulty.${attempt.difficulty}`)}
                  </td>
                  <td className="px-3 py-2 font-mono">
                    {format.number(attempt.score, { maximumFractionDigits: 2 })} /{' '}
                    {attempt.questionCount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 ? (
        <nav aria-label={t('pagination')} className="flex items-center justify-center gap-2">
          {page > 1 ? (
            <Button asChild variant="ghost" size="sm">
              <Link href={`/academy/history?page=${page - 1}`}>{t('previous')}</Link>
            </Button>
          ) : null}
          <span className="font-mono text-sm text-fg-2">
            {page} / {pages}
          </span>
          {page < pages ? (
            <Button asChild variant="ghost" size="sm">
              <Link href={`/academy/history?page=${page + 1}`}>{t('next')}</Link>
            </Button>
          ) : null}
        </nav>
      ) : null}
    </PageContainer>
  );
}
