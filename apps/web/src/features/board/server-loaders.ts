import { idSchema } from '@pika-tactics/validation';
import { notFound } from 'next/navigation';
import { ApiRequestError, apiServerFetch } from '@/lib/api-server';
import type { MapDetail, StrategyDetail } from '@/lib/api-types';

/** Chargement serveur d'une stratégie et de sa carte (éditeur et Briefing). */
export async function loadStrategy(id: string): Promise<StrategyDetail> {
  if (!idSchema.safeParse(id).success) notFound();
  try {
    return await apiServerFetch<StrategyDetail>(`/api/v1/strategies/${encodeURIComponent(id)}`);
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 400)) {
      notFound();
    }
    throw error;
  }
}

/** Carte retirée du référentiel : le document reste éditable sur fond neutre. */
export async function loadMap(slug: string): Promise<MapDetail> {
  try {
    return await apiServerFetch<MapDetail>(`/api/v1/maps/${encodeURIComponent(slug)}`);
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) {
      return {
        slug,
        name: { fr: slug, en: slug },
        kind: 'official',
        activeDuty: false,
        background: null,
        lower: null,
        callouts: [],
        vector: null,
        provenance: null,
        version: 1,
        calibration: null,
      };
    }
    throw error;
  }
}
