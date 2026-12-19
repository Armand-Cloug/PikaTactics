import { Badge, cn } from '@pika-tactics/ui';
import { utcToWallDate } from '@pika-tactics/validation';
import { ChevronLeft, ChevronRight, Swords, Target } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { AgendaEvent } from '@/lib/api-types';

/** Mois voisin (AAAA-MM). */
export function shiftMonth(month: string, delta: number): string {
  const [year, index] = month.split('-').map(Number) as [number, number];
  const date = new Date(Date.UTC(year, index - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function eventHref(event: AgendaEvent): string {
  return event.type === 'TRAINING' ? `/training/sessions/${event.id}` : `/matches/${event.id}`;
}

/** Jours affichés (semaines complètes, lundi en premier) en dates murales AAAA-MM-JJ. */
function monthGrid(month: string): { date: string; inMonth: boolean }[] {
  const [year, index] = month.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(year, index - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, index, 0)).getUTCDate();
  const cells = Math.ceil((offset + daysInMonth) / 7) * 7;
  return Array.from({ length: cells }, (_, cell) => {
    const date = new Date(Date.UTC(year, index - 1, 1 - offset + cell));
    return {
      date: date.toISOString().slice(0, 10),
      inMonth: date.getUTCMonth() === index - 1,
    };
  });
}

/**
 * Calendrier du mois : séances et matchs des équipes de l'utilisateur, placés
 * selon le fuseau d'affichage. Navigation par lien (`?month=`).
 */
export async function MonthCalendar({
  month,
  today,
  timeZone,
  events,
  hrefFor,
}: {
  month: string;
  today: string;
  timeZone: string;
  events: AgendaEvent[];
  hrefFor: (month: string) => string;
}) {
  const t = await getTranslations('events');
  const format = await getFormatter();
  const [year, index] = month.split('-').map(Number) as [number, number];
  const label = format.dateTime(new Date(Date.UTC(year, index - 1, 15)), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const byDay = new Map<string, AgendaEvent[]>();
  for (const event of events) {
    const day = utcToWallDate(new Date(event.startsAt), timeZone);
    byDay.set(day, [...(byDay.get(day) ?? []), event]);
  }
  const weekdays = Array.from({ length: 7 }, (_, day) =>
    format.dateTime(new Date(Date.UTC(2024, 0, 1 + day)), { weekday: 'short', timeZone: 'UTC' }),
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold uppercase tracking-wide text-fg first-letter:uppercase">
          {label}
        </h2>
        <nav aria-label={t('monthNavigation')} className="flex items-center gap-1">
          <Link
            href={hrefFor(shiftMonth(month, -1))}
            className="grid size-9 place-items-center rounded-md border border-line-strong text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent"
            aria-label={t('previousMonth')}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Link>
          <Link
            href={hrefFor(today.slice(0, 7))}
            className="rounded-md border border-line-strong px-3 py-1.5 text-sm text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent"
          >
            {t('today')}
          </Link>
          <Link
            href={hrefFor(shiftMonth(month, 1))}
            className="grid size-9 place-items-center rounded-md border border-line-strong text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent"
            aria-label={t('nextMonth')}
          >
            <ChevronRight className="size-4" aria-hidden />
          </Link>
        </nav>
      </div>
      <div className="overflow-hidden rounded-md border border-line">
        <div className="grid grid-cols-7 border-b border-line bg-raised/50" aria-hidden>
          {weekdays.map((weekday) => (
            <span
              key={weekday}
              className="px-1 py-1.5 text-center font-display text-xs font-bold uppercase tracking-wider text-fg-3"
            >
              {weekday}
            </span>
          ))}
        </div>
        <ol className="grid grid-cols-7">
          {monthGrid(month).map(({ date, inMonth }) => {
            const dayEvents = byDay.get(date) ?? [];
            const dayLabel = format.dateTime(new Date(`${date}T12:00:00Z`), {
              dateStyle: 'full',
              timeZone: 'UTC',
            });
            return (
              <li
                key={date}
                className={cn(
                  'min-h-16 border-b border-r border-line p-1 sm:min-h-24 [&:nth-child(7n)]:border-r-0',
                  inMonth ? 'bg-bg-2' : 'bg-bg/60',
                )}
              >
                <p
                  className={cn(
                    'mb-1 font-mono text-xs',
                    date === today
                      ? 'inline-grid size-6 place-items-center rounded-sm bg-accent font-bold text-accent-fg'
                      : inMonth
                        ? 'text-fg-2'
                        : 'text-fg-3/60',
                  )}
                >
                  <span className="sr-only">{dayLabel}</span>
                  <span aria-hidden>{Number(date.slice(8))}</span>
                </p>
                {dayEvents.length > 0 ? (
                  <ul className="space-y-1">
                    {dayEvents.map((event) => {
                      const Icon = event.type === 'MATCH' ? Swords : Target;
                      const cancelled = event.status === 'CANCELLED';
                      return (
                        <li key={event.id}>
                          <Link
                            href={eventHref(event)}
                            className={cn(
                              'flex items-center gap-1 truncate rounded-sm border-l-2 px-1 py-0.5 text-[0.6875rem] leading-tight hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent',
                              event.type === 'MATCH'
                                ? 'border-side-t bg-side-t/10 text-amber-200'
                                : 'border-side-ct bg-side-ct/10 text-blue-200',
                              cancelled && 'line-through opacity-60',
                            )}
                          >
                            <Icon className="size-3 shrink-0" aria-hidden />
                            <span className="hidden font-mono sm:inline">
                              {format.dateTime(new Date(event.startsAt), { timeStyle: 'short' })}
                            </span>
                            <span className="sr-only">
                              {t(event.type === 'MATCH' ? 'typeMatch' : 'typeTraining')} ·{' '}
                              {format.dateTime(new Date(event.startsAt), { timeStyle: 'short' })}
                              {' · '}
                            </span>
                            <span className="hidden truncate sm:inline">{event.title}</span>
                            <span className="sr-only sm:hidden">{event.title}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
      <p className="flex flex-wrap gap-2 text-xs text-fg-2">
        <Badge tone="ct">
          <Target className="size-3" aria-hidden /> {t('typeTraining')}
        </Badge>
        <Badge tone="t">
          <Swords className="size-3" aria-hidden /> {t('typeMatch')}
        </Badge>
        <span>{t('timeZoneNote', { timeZone })}</span>
      </p>
    </div>
  );
}
