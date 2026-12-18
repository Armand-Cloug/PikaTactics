'use client';

import type { MapLevel } from '@pika-tactics/tactical-engine';
import { Button, cn } from '@pika-tactics/ui';
import { Layers2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { MapDetail } from '@/lib/api-types';
import { useBoard, useBoardApi } from './store';

/** Étages disponibles : l'étage inférieur n'existe que si son radar a été extrait. */
export function mapLevels(map: MapDetail): MapLevel[] {
  return map.lower ? ['main', 'lower'] : ['main'];
}

/** Bascule d'étage affiché (éditeur et Briefing) ; rien si la carte n'a qu'un étage. */
export function LevelSwitch({ className }: { className?: string }) {
  const t = useTranslations('board.levels');
  const api = useBoardApi();
  const level = useBoard((state) => state.level);
  const levels = useBoard((state) => state.levels);
  if (levels.length < 2) return null;
  return (
    <div role="group" aria-label={t('label')} className={cn('flex items-center gap-1', className)}>
      <Layers2 aria-hidden className="size-4 text-fg-3" />
      {levels.map((candidate) => (
        <Button
          key={candidate}
          size="sm"
          variant={candidate === level ? 'primary' : 'ghost'}
          aria-pressed={candidate === level}
          onClick={() => api.getState().setLevel(candidate)}
        >
          {t(candidate)}
        </Button>
      ))}
    </div>
  );
}
