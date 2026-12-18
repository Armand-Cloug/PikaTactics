import { boardDocumentSchema } from '@pika-tactics/tactical-engine';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { loadMap, loadStrategy } from '@/features/board/server-loaders';
import { BriefingView } from '@/features/briefing/briefing-view';
import { enterLocale } from '@/i18n/locale';
import { serverConfig } from '@/lib/config';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  try {
    const [strategy, t] = await Promise.all([loadStrategy(id), getTranslations('briefing')]);
    return { title: `${t('title')} · ${strategy.title}` };
  } catch {
    return {};
  }
}

export default async function BriefingPage({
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
    <BriefingView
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
