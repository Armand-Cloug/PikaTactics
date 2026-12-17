import { boardDocumentSchema } from '@pika-tactics/tactical-engine';
import { idSchema } from '@pika-tactics/validation';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BoardEditor } from '@/features/board/board-editor';
import { enterLocale } from '@/i18n/locale';
import { ApiRequestError, apiServerFetch } from '@/lib/api-server';
import type { MapDetail, StrategyDetail } from '@/lib/api-types';

async function loadStrategy(id: string): Promise<StrategyDetail> {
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
async function loadMap(slug: string): Promise<MapDetail> {
  try {
    return await apiServerFetch<MapDetail>(`/api/v1/maps/${encodeURIComponent(slug)}`);
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) {
      return {
        slug,
        name: { fr: slug, en: slug },
        kind: 'official',
        background: null,
        callouts: [],
        vector: null,
        provenance: null,
      };
    }
    throw error;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  try {
    const strategy = await loadStrategy(id);
    return { title: strategy.title };
  } catch {
    return {};
  }
}

export default async function BoardPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const locale = await enterLocale(params);
  const { id } = await params;
  const strategy = await loadStrategy(id);
  const map = await loadMap(strategy.mapSlug);
  const parsed = boardDocumentSchema.safeParse(strategy.document);
  if (!parsed.success) throw new Error('Document de stratégie illisible');
  return (
    <BoardEditor
      key={strategy.id}
      strategy={strategy}
      document={parsed.data}
      map={map}
      mapName={map.name[locale]}
      locale={locale}
    />
  );
}
