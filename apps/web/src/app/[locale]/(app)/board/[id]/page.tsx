import { boardDocumentSchema } from '@pika-tactics/tactical-engine';
import type { Metadata } from 'next';
import { BoardEditor } from '@/features/board/board-editor';
import { loadMap, loadStrategy } from '@/features/board/server-loaders';
import { enterLocale } from '@/i18n/locale';
import { serverConfig } from '@/lib/config';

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
      // Nouvelle époque (document remplacé) : session et état repartent de zéro.
      key={`${strategy.id}:${strategy.collabEpoch}`}
      strategy={strategy}
      document={parsed.data}
      map={map}
      mapName={map.name[locale]}
      locale={locale}
      collabUrl={serverConfig.collabPublicUrl}
    />
  );
}
