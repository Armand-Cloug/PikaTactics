import { Badge, cn } from '@pika-tactics/ui';
import { Swords, Target } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { AgendaEvent } from '@/lib/api-types';
import { AVAILABILITY_TONE, MATCH_STATUS_TONE, TRAINING_STATUS_TONE } from './event-meta';
import { eventHref } from './month-calendar';

/** Liste chronologique d'événements (prochains entraînements et matchs). */
export async function AgendaList({
  events,
  showTeam,
  compact = false,
}: {
  events: AgendaEvent[];
  showTeam: boolean;
  compact?: boolean;
}) {
  const t = await getTranslations('events');
  const tTraining = await getTranslations('training');
  const format = await getFormatter();
  return (
    <ul className="divide-y divide-line">
      {events.map((event) => {
        const Icon = event.type === 'MATCH' ? Swords : Target;
        const statusTone =
          event.type === 'MATCH'
            ? MATCH_STATUS_TONE[event.status]
            : TRAINING_STATUS_TONE[event.status];
        return (
          <li key={`${event.type}-${event.id}`} className="group relative flex gap-3 py-3">
            <span
              className={cn(
                'mt-0.5 grid size-8 shrink-0 place-items-center rounded-sm border',
                event.type === 'MATCH'
                  ? 'border-side-t/50 bg-side-t/10 text-amber-300'
                  : 'border-side-ct/50 bg-side-ct/10 text-blue-300',
              )}
            >
              <Icon className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-mono text-xs text-fg-2">
                <time dateTime={event.startsAt}>
                  {format.dateTime(new Date(event.startsAt), {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </time>
                {showTeam ? ` · ${event.team.tag ?? event.team.name}` : ''}
              </p>
              <p className="truncate font-medium text-fg">
                <Link
                  href={eventHref(event)}
                  className="after:absolute after:inset-0 focus-visible:outline-none group-focus-within:text-accent"
                >
                  {event.type === 'MATCH' ? t('versus', { opponent: event.title }) : event.title}
                </Link>
              </p>
              {compact ? null : (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge>
                    {event.type === 'MATCH' ? event.format : tTraining(`kinds.${event.kind}`)}
                  </Badge>
                  {event.status !== 'PLANNED' && event.status !== 'SCHEDULED' ? (
                    <Badge tone={statusTone}>{t(`status.${event.status}`)}</Badge>
                  ) : null}
                  {event.myAvailability ? (
                    <Badge tone={AVAILABILITY_TONE[event.myAvailability]}>
                      {t(`availabilityShort.${event.myAvailability}`)}
                    </Badge>
                  ) : null}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
