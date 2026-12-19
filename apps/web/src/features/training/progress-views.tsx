import { Badge, EmptyState, Panel, PanelBody, PanelHeader, Stat } from '@pika-tactics/ui';
import { LineChart } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { MemberProgress, RatingAverage, TeamProgress } from '@/lib/api-types';

const STAT = 'rounded-md border border-line bg-bg-2 p-4';

/** Moyenne affichée avec son effectif ; « — » sans note. */
async function ratingText(rating: RatingAverage): Promise<string> {
  const t = await getTranslations('training.progress');
  const format = await getFormatter();
  return rating.value === null
    ? t('noRating')
    : t('average', {
        value: format.number(rating.value, { maximumFractionDigits: 2 }),
        count: rating.count,
      });
}

/**
 * Séances réalisées par mois : barres horizontales fines (une seule série,
 * valeur écrite à côté de chaque barre, liste lisible sans la couleur).
 */
async function MonthBars({ months }: { months: TeamProgress['months'] }) {
  const t = await getTranslations('training.progress');
  const format = await getFormatter();
  const max = Math.max(1, ...months.map((month) => month.done));
  return (
    <ol className="space-y-2" aria-label={t('monthsTitle')}>
      {months.map((month) => {
        const [year, index] = month.month.split('-').map(Number) as [number, number];
        const label = format.dateTime(new Date(Date.UTC(year, index - 1, 15)), {
          month: 'short',
          year: '2-digit',
          timeZone: 'UTC',
        });
        return (
          <li key={month.month} className="grid grid-cols-[4.5rem_1fr_2.5rem] items-center gap-3">
            <span className="font-mono text-xs text-fg-2">{label}</span>
            <span className="h-2.5 rounded-none bg-raised/60" aria-hidden>
              {month.done > 0 ? (
                <span
                  className="block h-full rounded-r-[4px] bg-accent"
                  style={{ width: `${(month.done / max) * 100}%` }}
                />
              ) : null}
            </span>
            <span className="text-right font-mono text-sm text-fg">
              <span className="sr-only">{t('monthValue', { month: label })} </span>
              {month.done}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export async function TeamProgressView({
  progress,
  canManage,
}: {
  progress: TeamProgress;
  canManage: boolean;
}) {
  const t = await getTranslations('training.progress');
  const format = await getFormatter();
  const window = {
    from: format.dateTime(new Date(progress.window.from), { dateStyle: 'medium' }),
    to: format.dateTime(new Date(progress.window.to), { dateStyle: 'medium' }),
  };
  const ratings = await Promise.all(progress.strategies.map((entry) => ratingText(entry.rating)));
  return (
    <div className="space-y-5">
      <p className="text-sm text-fg-2">{t('window', window)}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat className={STAT} label={t('sessionsDone')} value={progress.sessions.done} />
        <Stat className={STAT} label={t('sessionsPlanned')} value={progress.sessions.planned} />
        <Stat
          className={STAT}
          label={t('planDone')}
          value={t('ofTotal', { done: progress.plan.done, total: progress.plan.total })}
        />
        <Stat
          className={STAT}
          label={t('objectivesAchieved')}
          value={t('ofTotal', {
            done: progress.objectives.achieved,
            total:
              progress.objectives.active +
              progress.objectives.achieved +
              progress.objectives.abandoned,
          })}
        />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel aria-label={t('monthsTitle')}>
          <PanelHeader title={t('monthsTitle')} />
          <PanelBody>
            <MonthBars months={progress.months} />
          </PanelBody>
        </Panel>
        <Panel aria-label={t('strategiesTitle')}>
          <PanelHeader title={t('strategiesTitle')} />
          <PanelBody className="space-y-2">
            {progress.strategies.length === 0 ? (
              <p className="text-sm text-fg-2">{t('strategiesEmpty')}</p>
            ) : (
              <ul className="divide-y divide-line">
                {progress.strategies.map((entry, index) => (
                  <li
                    key={entry.strategyId ?? `${entry.title}-${index}`}
                    className="flex flex-wrap items-baseline justify-between gap-2 py-2"
                  >
                    {entry.strategyId ? (
                      <Link
                        href={`/board/${entry.strategyId}`}
                        className="min-w-0 truncate text-sm font-medium text-fg hover:underline"
                      >
                        {entry.title}
                      </Link>
                    ) : (
                      <span className="min-w-0 truncate text-sm text-fg-2">{entry.title}</span>
                    )}
                    <span className="font-mono text-xs text-fg-2">
                      {t('worked', { count: entry.worked })} · {ratings[index]}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-fg-3">{t('strategiesMethod')}</p>
          </PanelBody>
        </Panel>
      </div>
      {canManage && progress.attendance ? (
        <Panel aria-label={t('attendanceTitle')}>
          <PanelHeader title={t('attendanceTitle')} />
          <PanelBody className="space-y-2">
            <p className="flex flex-wrap gap-1.5">
              <Badge>{t('recorded', { count: progress.attendance.recorded })}</Badge>
              <Badge tone={progress.attendance.present > 0 ? 'success' : 'neutral'}>
                {t('present', { count: progress.attendance.present })}
              </Badge>
              <Badge tone={progress.attendance.late > 0 ? 'accent' : 'neutral'}>
                {t('late', { count: progress.attendance.late })}
              </Badge>
              <Badge tone={progress.attendance.absent > 0 ? 'danger' : 'neutral'}>
                {t('absent', { count: progress.attendance.absent })}
              </Badge>
            </p>
            <p className="text-xs text-fg-3">{t('attendanceMethod')}</p>
          </PanelBody>
        </Panel>
      ) : null}
    </div>
  );
}

export async function MemberProgressView({ progress }: { progress: MemberProgress }) {
  const t = await getTranslations('training.progress');
  const tp = await getTranslations('training.participants');
  const tk = await getTranslations('training.kinds');
  const format = await getFormatter();
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat className={STAT} label={t('invited')} value={progress.attendance.invited} />
        <Stat
          className={STAT}
          label={t('presentLabel')}
          value={t('ofTotal', {
            done: progress.attendance.present + progress.attendance.late,
            total: progress.attendance.invited - progress.attendance.unrecorded,
          })}
        />
        <Stat
          className={STAT}
          label={t('answered')}
          value={t('ofTotal', {
            done: progress.availability.answered,
            total: progress.attendance.invited,
          })}
        />
        <Stat
          className={STAT}
          label={t('ratingLabel')}
          value={
            progress.rating.value === null
              ? '—'
              : format.number(progress.rating.value, { maximumFractionDigits: 2 })
          }
          hint={t('ratingCount', { count: progress.rating.count })}
        />
      </div>
      <p className="text-xs text-fg-3">{t('memberMethod')}</p>
      <Panel aria-label={t('evaluationsTitle')}>
        <PanelHeader title={t('evaluationsTitle')} />
        <PanelBody>
          {progress.evaluations.length === 0 ? (
            <EmptyState icon={<LineChart />} title={t('evaluationsEmpty')} />
          ) : (
            <ul className="divide-y divide-line">
              {progress.evaluations.map((entry) => (
                <li key={entry.session.id} className="space-y-1 py-2.5">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/training/sessions/${entry.session.id}`}
                      className="text-sm font-medium text-fg hover:underline"
                    >
                      {entry.session.title}
                    </Link>
                    <span className="font-mono text-xs text-fg-3">
                      {format.dateTime(new Date(entry.session.startsAt), { dateStyle: 'medium' })} ·{' '}
                      {tk(entry.session.kind)}
                    </span>
                  </p>
                  <p className="flex flex-wrap gap-1.5">
                    {entry.attendance ? (
                      <Badge>{tp(`attendance.${entry.attendance}`)}</Badge>
                    ) : null}
                    {entry.rating ? (
                      <Badge tone="accent">{tp('rated', { rating: entry.rating })}</Badge>
                    ) : null}
                  </p>
                  {entry.feedback ? (
                    <p className="whitespace-pre-line text-sm text-fg-2">{entry.feedback}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </PanelBody>
      </Panel>
    </div>
  );
}
