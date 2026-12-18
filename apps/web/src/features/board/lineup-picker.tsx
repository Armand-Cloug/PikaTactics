'use client';

import {
  addElementAtPhase,
  createId,
  DOCUMENT_LIMITS,
  isEditableLayer,
  type BoardElement,
} from '@pika-tactics/tactical-engine';
import { Button, Callout, Dialog, DialogContent, Input } from '@pika-tactics/ui';
import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { apiFetch } from '@/lib/api-client';
import type { LineupSummary, StrategyDetail } from '@/lib/api-types';
import { GrenadeBadge, VerificationBadge } from '../lineups/lineup-badges';
import { BOARD_KIND, floorToLevel } from '../lineups/lineup-meta';
import { canWrite, useBoardApi } from './store';

/**
 * Réutiliser une lineup de l'Utility Lab dans le Tactical Board : grenade
 * posée sur le point d'impact, trajet depuis la position de lancer, liée à la
 * lineup (même espace que la stratégie, ADR 0017).
 */
export function LineupPickerDialog({
  strategy,
  open,
  onClose,
}: {
  strategy: Pick<StrategyDetail, 'mapSlug' | 'scope'>;
  open: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('board.lineups');
  const tl = useTranslations('lineups');
  const tc = useTranslations('common');
  const toMessage = useErrorMessage();
  const api = useBoardApi();
  const [result, setResult] = useState<{ lineups: LineupSummary[]; error: string | null } | null>(
    null,
  );
  const [query, setQuery] = useState('');
  const url =
    strategy.scope.type === 'team'
      ? `/api/v1/teams/${encodeURIComponent(strategy.scope.slug)}/lineups`
      : '/api/v1/users/me/lineups';

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    apiFetch<{ lineups: LineupSummary[] }>(
      `${url}?mapSlug=${encodeURIComponent(strategy.mapSlug)}&sort=title`,
    )
      .then((response) => {
        if (!cancelled) setResult({ lineups: response.lineups, error: null });
      })
      .catch((caught: unknown) => {
        if (!cancelled) setResult({ lineups: [], error: toMessage(caught) });
      });
    return () => {
      cancelled = true;
    };
  }, [open, url, strategy.mapSlug, toMessage]);

  function insert(lineup: LineupSummary) {
    const state = api.getState();
    const document = state.document;
    if (!canWrite(state) || document.elements.length >= DOCUMENT_LIMITS.elements) return;
    const layerId = isEditableLayer(document, state.activeLayerId)
      ? state.activeLayerId
      : document.layers.find((layer) => isEditableLayer(document, layer.id))?.id;
    if (!layerId) return;
    const level = floorToLevel(lineup.landing.floor);
    const element: BoardElement = {
      id: createId(),
      layerId,
      type: 'grenade',
      kind: BOARD_KIND[lineup.grenade],
      x: lineup.landing.x,
      y: lineup.landing.y,
      // Trajet tracé seulement si lancer et impact sont sur le même étage.
      from:
        lineup.throw.floor === lineup.landing.floor
          ? { x: lineup.throw.x, y: lineup.throw.y }
          : null,
      lineupId: lineup.id,
      ...(level === 'lower' ? { level } : {}),
    };
    state.apply(addElementAtPhase(document, state.phaseIndex, element, state.branchId));
    if (state.level !== level) state.setLevel(level);
    state.select([element.id]);
    onClose();
  }

  const needle = query.trim().toLowerCase();
  const lineups = (result?.lineups ?? []).filter(
    (lineup) =>
      !needle ||
      lineup.title.toLowerCase().includes(needle) ||
      lineup.tags.some((tag) => tag.includes(needle)),
  );

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent
        title={t('title')}
        description={t('description')}
        closeLabel={tc('close')}
        className="max-w-2xl"
      >
        <label className="relative">
          <span className="sr-only">{t('search')}</span>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-3"
            aria-hidden
          />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('search')}
            className="pl-9"
          />
        </label>
        {result?.error ? (
          <Callout tone="danger" role="alert">
            {result.error}
          </Callout>
        ) : null}
        {result === null ? (
          <p className="text-sm text-fg-2">{tl('loading')}</p>
        ) : lineups.length === 0 ? (
          <p className="text-sm text-fg-2">{t('empty')}</p>
        ) : (
          <ul className="grid max-h-[50dvh] gap-1 overflow-y-auto">
            {lineups.map((lineup) => (
              <li
                key={lineup.id}
                className="flex items-center gap-3 rounded-md border border-line bg-bg px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-fg">{lineup.title}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <GrenadeBadge type={lineup.grenade} />
                    <VerificationBadge lineup={lineup} />
                  </div>
                </div>
                <Button size="sm" variant="outline" onClick={() => insert(lineup)}>
                  {t('insert')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
