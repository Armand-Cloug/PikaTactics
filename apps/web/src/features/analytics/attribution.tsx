import { cn } from '@pika-tactics/ui';
import { ExternalLink } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { LeetifySource } from '@/lib/api-types';
import { LEETIFY_HOME } from './leetify-links';

/**
 * Lien texte « View on Leetify » exigé par les conditions développeurs
 * Leetify : lisible, en gras, souligné, rose Leetify.
 */
export function ViewOnLeetify({ href, className }: { href: string; className?: string }) {
  const t = useTranslations('analytics.attribution');
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        'inline-flex items-center gap-1 text-sm font-bold text-leetify underline underline-offset-2 hover:no-underline',
        className,
      )}
    >
      {t('viewOnLeetify')}
      <ExternalLink className="size-3.5" aria-hidden />
      <span className="sr-only">{t('newTab')}</span>
    </a>
  );
}

/**
 * Attribution obligatoire sur toute page affichant des données Leetify :
 * logo officiel non modifié « Data provided by Leetify » relié à leetify.com,
 * mention de non-affiliation et fraîcheur du cache temporaire.
 */
export function LeetifyAttribution({ source }: { source?: LeetifySource | null }) {
  const t = useTranslations('analytics.attribution');
  const format = useFormatter();
  return (
    <aside
      aria-label={t('label')}
      className="flex flex-col gap-4 rounded-md border border-line bg-panel px-4 py-3 sm:flex-row sm:items-center"
    >
      <a href={LEETIFY_HOME} target="_blank" rel="noopener noreferrer" className="shrink-0">
        {/* eslint-disable-next-line @next/next/no-img-element -- logo officiel servi tel quel */}
        <img
          src="/brand/leetify/data-provided-by-leetify-white.png"
          alt={t('badgeAlt')}
          width={140}
          height={60}
          className="h-[60px] w-[140px]"
        />
        <span className="sr-only">{t('newTab')}</span>
      </a>
      <div className="grid gap-1 text-xs text-fg-2">
        <p>{t('disclaimer')}</p>
        {source ? (
          <p className="font-mono">
            {t('freshness', {
              fetched: format.dateTime(new Date(source.fetchedAt), {
                dateStyle: 'short',
                timeStyle: 'short',
              }),
              expires: format.dateTime(new Date(source.expiresAt), {
                dateStyle: 'short',
                timeStyle: 'short',
              }),
            })}
          </p>
        ) : null}
      </div>
    </aside>
  );
}

/** Marque une donnée comme provenant de Leetify (distincte des données Pika Tactics). */
export function LeetifyDataTag() {
  const t = useTranslations('analytics.attribution');
  return (
    <span className="rounded-xs border border-leetify/40 px-1.5 py-0.5 font-mono text-[0.6875rem] uppercase tracking-wider text-leetify">
      {t('tag')}
    </span>
  );
}

/** Badge seul (cartes du tableau de bord) : logo officiel relié à leetify.com. */
export function LeetifyBadge() {
  const t = useTranslations('analytics.attribution');
  return (
    <a href={LEETIFY_HOME} target="_blank" rel="noopener noreferrer" className="inline-block">
      {/* eslint-disable-next-line @next/next/no-img-element -- logo officiel servi tel quel */}
      <img
        src="/brand/leetify/data-provided-by-leetify-white.png"
        alt={t('badgeAlt')}
        width={112}
        height={48}
        className="h-12 w-28"
      />
      <span className="sr-only">{t('newTab')}</span>
    </a>
  );
}
