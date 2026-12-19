import { Badge, SideBadge } from '@pika-tactics/ui';
import {
  BookOpen,
  Copy,
  Dumbbell,
  GraduationCap,
  Heart,
  Map,
  MessageSquare,
  Star,
} from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { PublicationKind, PublicationSummary } from '@/lib/api-types';
import { GrenadeBadge } from '../lineups/lineup-badges';

export const KIND_ICON: Record<PublicationKind, typeof Map> = {
  STRATEGY: Map,
  PLAYBOOK: BookOpen,
  LINEUP: Star,
  EXERCISE: Dumbbell,
  QUIZ: GraduationCap,
};

/** Moyenne affichée avec son effectif (jamais une moyenne sans le nombre de notes). */
export function RatingLabel({ average, count }: { average: number | null; count: number }) {
  const t = useTranslations('community');
  const format = useFormatter();
  if (count === 0 || average === null) {
    return <span className="text-fg-3">{t('noRating')}</span>;
  }
  return (
    <span className="inline-flex items-center gap-1" title={t('ratingTitle', { count })}>
      <Star aria-hidden className="size-3.5 fill-accent text-accent" />
      <span className="font-mono text-fg">
        {format.number(average, { maximumFractionDigits: 1, minimumFractionDigits: 1 })}
      </span>
      <span className="text-fg-3">({t('ratings', { count })})</span>
    </span>
  );
}

export function PublicationCard({
  publication,
  mapName,
  footer,
}: {
  publication: PublicationSummary;
  mapName?: string | null;
  footer?: React.ReactNode;
}) {
  const t = useTranslations('community');
  const format = useFormatter();
  const Icon = KIND_ICON[publication.kind];
  const { stats } = publication;
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-md border border-line bg-bg-2 transition-colors focus-within:border-accent hover:border-line-strong">
      {publication.cover ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={publication.cover.url}
          alt=""
          width={publication.cover.width}
          height={publication.cover.height}
          loading="lazy"
          className="aspect-video w-full border-b border-line object-cover"
        />
      ) : (
        <div className="tactical-grid flex aspect-video items-center justify-center border-b border-line bg-bg">
          <Icon aria-hidden className="size-10 text-fg-3" />
        </div>
      )}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="accent">
            <Icon aria-hidden />
            {t(`kind.${publication.kind}`)}
          </Badge>
          {publication.grenade ? <GrenadeBadge type={publication.grenade} /> : null}
          {publication.side === 'T' || publication.side === 'CT' ? (
            <SideBadge side={publication.side} />
          ) : null}
          {publication.visibility === 'LINK' ? <Badge>{t('visibility.LINK')}</Badge> : null}
          {publication.status === 'HIDDEN' ? (
            <Badge tone="danger">{t('status.HIDDEN')}</Badge>
          ) : null}
        </div>
        <h3 className="font-display text-lg font-bold uppercase leading-tight tracking-wide text-fg">
          <Link
            href={`/community/p/${publication.id}`}
            className="rounded-sm after:absolute after:inset-0 focus-visible:outline-none"
          >
            {publication.title}
          </Link>
        </h3>
        {publication.summary ? (
          <p className="line-clamp-2 text-sm text-fg-2">{publication.summary}</p>
        ) : null}
        <p className="text-xs text-fg-3">
          {[
            mapName,
            publication.team
              ? `${publication.team.name}${publication.team.tag ? ` [${publication.team.tag}]` : ''}`
              : (publication.author?.name ?? t('formerAuthor')),
            format.dateTime(new Date(publication.publishedAt), { dateStyle: 'medium' }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-fg-2">
          <RatingLabel average={stats.ratingAverage} count={stats.ratingCount} />
          <span className="inline-flex items-center gap-1" title={t('stats.favorites')}>
            <Heart aria-hidden className="size-3.5" />
            <span className="sr-only">{t('stats.favorites')}</span>
            {stats.favoriteCount}
          </span>
          <span className="inline-flex items-center gap-1" title={t('stats.copies')}>
            <Copy aria-hidden className="size-3.5" />
            <span className="sr-only">{t('stats.copies')}</span>
            {stats.copyCount}
          </span>
          <span className="inline-flex items-center gap-1" title={t('stats.comments')}>
            <MessageSquare aria-hidden className="size-3.5" />
            <span className="sr-only">{t('stats.comments')}</span>
            {stats.commentCount}
          </span>
        </div>
        {footer ? <div className="relative z-10 border-t border-line pt-2">{footer}</div> : null}
      </div>
    </article>
  );
}
