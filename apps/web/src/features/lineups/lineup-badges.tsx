'use client';

import { Badge } from '@pika-tactics/ui';
import { useTranslations } from 'next-intl';
import type { GrenadeType, LineupSummary } from '@/lib/api-types';
import { VERIFICATION_TONE, effectiveVerification, grenadeStyle } from './lineup-meta';

/** Type de grenade : pastille de couleur + libellé (jamais la couleur seule). */
export function GrenadeBadge({ type }: { type: GrenadeType }) {
  const t = useTranslations('lineups.grenade');
  const style = grenadeStyle(type);
  return (
    <Badge className="bg-bg/85">
      <span
        aria-hidden
        className="inline-block size-2.5 rounded-full border"
        style={{ backgroundColor: style.fill, borderColor: style.stroke }}
      />
      {t(type)}
    </Badge>
  );
}

export function VerificationBadge({ lineup }: { lineup: LineupSummary }) {
  const t = useTranslations('lineups.verification');
  const state = effectiveVerification(lineup);
  return <Badge tone={VERIFICATION_TONE[state]}>{t(state)}</Badge>;
}
