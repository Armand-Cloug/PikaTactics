import type { Availability } from '@pika-tactics/validation';
import { Badge, Panel, PanelBody, PanelHeader, cn } from '@pika-tactics/ui';
import { useTranslations } from 'next-intl';
import type { AvailabilityCounts } from '@/lib/api-types';
import { AvailabilityControl } from './availability-control';
import { AVAILABILITY_TONE } from './event-meta';

/** Décompte des réponses ; un compteur nul reste neutre pour ne pas alerter à tort. */
export function AvailabilitySummary({ counts }: { counts: AvailabilityCounts }) {
  const t = useTranslations('events');
  const unknown = counts.participants - counts.available - counts.maybe - counts.unavailable;
  return (
    <Panel aria-label={t('availabilitySummary')}>
      <PanelBody>
        <p className="eyebrow mb-2">{t('availabilitySummary')}</p>
        <p className="flex flex-wrap gap-1.5">
          <Badge tone={counts.available > 0 ? 'success' : 'neutral'}>
            {t('countAvailable', { count: counts.available })}
          </Badge>
          <Badge tone={counts.maybe > 0 ? 'accent' : 'neutral'}>
            {t('countMaybe', { count: counts.maybe })}
          </Badge>
          <Badge tone={counts.unavailable > 0 ? 'danger' : 'neutral'}>
            {t('countUnavailable', { count: counts.unavailable })}
          </Badge>
          <Badge>{t('countUnknown', { count: unknown })}</Badge>
        </p>
      </PanelBody>
    </Panel>
  );
}

/** Ma réponse (si je suis convoqué) puis le décompte de l'équipe. */
export function AvailabilityBlock({
  url,
  me,
  counts,
  className,
}: {
  url: string;
  me?: { availability: Availability; availabilityNote: string | null } | null;
  counts: AvailabilityCounts;
  className?: string;
}) {
  const t = useTranslations('events');
  return (
    <div className={cn('space-y-5', className)}>
      {me ? (
        <Panel aria-label={t('myAvailability')}>
          <PanelHeader
            title={t('myAvailability')}
            actions={
              <Badge tone={AVAILABILITY_TONE[me.availability]}>
                {t(`availabilityShort.${me.availability}`)}
              </Badge>
            }
          />
          <PanelBody>
            <AvailabilityControl url={url} current={me.availability} note={me.availabilityNote} />
          </PanelBody>
        </Panel>
      ) : null}
      <AvailabilitySummary counts={counts} />
    </div>
  );
}
