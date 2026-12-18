'use client';

import { Badge, Button, Callout, Dialog, DialogContent } from '@pika-tactics/ui';
import { ExternalLink } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { LineupDetail } from '@/lib/api-types';
import { GrenadeBadge, VerificationBadge } from './lineup-badges';

type LineupState = { id: string; lineup: LineupDetail | null; failed: boolean };

/** Cache par page : une lineup affichée plusieurs fois n'est chargée qu'une fois. */
const cache = new Map<string, Promise<LineupDetail | null>>();

function fetchLineup(id: string): Promise<LineupDetail | null> {
  let pending = cache.get(id);
  if (!pending) {
    // Supprimée, d'un autre espace ou sans droit : « indisponible ».
    pending = apiFetch<LineupDetail>(`/api/v1/lineups/${id}`).catch(() => null);
    cache.set(id, pending);
  }
  return pending;
}

/** Lineup liée à une grenade (titre et détails), ou null si indisponible. */
export function useLinkedLineup(id: string | undefined): {
  lineup: LineupDetail | null;
  loading: boolean;
} {
  const [state, setState] = useState<LineupState | null>(null);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void fetchLineup(id).then((lineup) => {
      if (!cancelled) setState({ id, lineup, failed: lineup === null });
    });
    return () => {
      cancelled = true;
    };
  }, [id]);
  if (!id) return { lineup: null, loading: false };
  const current = state?.id === id ? state : null;
  return { lineup: current?.lineup ?? null, loading: current === null };
}

/**
 * Fiche condensée d'une lineup (Briefing, Tactical Board) : comment la lancer
 * et ses captures, sans quitter la stratégie.
 */
export function LineupQuickView({ id, onClose }: { id: string | null; onClose: () => void }) {
  const t = useTranslations('lineups');
  const tc = useTranslations('common');
  const { lineup, loading } = useLinkedLineup(id ?? undefined);
  return (
    <Dialog open={id !== null} onOpenChange={(open) => (open ? null : onClose())}>
      {id ? (
        <DialogContent
          title={lineup?.title ?? (loading ? t('loading') : t('linked.unavailableTitle'))}
          closeLabel={tc('close')}
          className="max-w-3xl"
        >
          {loading ? null : !lineup ? (
            <Callout tone="info">{t('linked.unavailable')}</Callout>
          ) : (
            <div className="grid gap-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <GrenadeBadge type={lineup.grenade} />
                <VerificationBadge lineup={lineup} />
                <Badge>{t(`movement.${lineup.movement}`)}</Badge>
                <Badge>{t(`click.${lineup.click}`)}</Badge>
              </div>
              {lineup.throwSpot ? (
                <p>
                  <span className="text-fg-3">{t('fields.throwSpot')} : </span>
                  {lineup.throwSpot}
                </p>
              ) : null}
              {lineup.aim ? (
                <p>
                  <span className="text-fg-3">{t('fields.aim')} : </span>
                  {lineup.aim}
                </p>
              ) : null}
              {lineup.instructions ? (
                <p className="whitespace-pre-line">{lineup.instructions}</p>
              ) : null}
              {lineup.media.length > 0 ? (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {lineup.media.map((media) => (
                    <li key={media.id} className="overflow-hidden rounded-md border border-line">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={media.url}
                        alt={media.caption ?? t(`media.kind.${media.kind}`)}
                        width={media.width}
                        height={media.height}
                        className="aspect-video w-full bg-bg object-contain"
                      />
                      <p className="px-2 py-1 text-xs text-fg-2">
                        {t(`media.kind.${media.kind}`)}
                        {media.caption ? ` · ${media.caption}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="text-xs text-fg-3">{t('trajectoryNote')}</p>
              <div className="flex justify-end">
                <Button asChild variant="outline" size="sm">
                  <Link href={`/utility/${lineup.id}`} target="_blank" rel="noopener">
                    <ExternalLink aria-hidden />
                    {t('linked.open')}
                  </Link>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
