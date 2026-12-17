import { gameMapSlugSchema } from '@pika-tactics/validation';
import { Button } from '@pika-tactics/ui';
import { ArrowLeft } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { MapAdminEditor } from '@/features/admin/maps/map-admin-editor';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { ApiRequestError, apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { AdminMap } from '@/lib/api-types';

export default async function AdminMapPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  await enterLocale(params);
  const { slug } = await params;
  const user = await getCurrentUser();
  if (!user?.permissions.includes('admin.referential.manage')) notFound();
  if (!gameMapSlugSchema.safeParse(slug).success) notFound();
  let map: AdminMap;
  try {
    map = await apiServerFetch<AdminMap>(`/api/v1/admin/maps/${encodeURIComponent(slug)}`);
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) notFound();
    throw error;
  }
  const t = await getTranslations('adminMaps');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/maps">
            <ArrowLeft aria-hidden />
            {t('back')}
          </Link>
        </Button>
        <h2 className="font-display text-2xl font-bold uppercase tracking-wide">{map.name}</h2>
        <span className="font-mono text-sm text-fg-2">{map.slug}</span>
      </div>
      <MapAdminEditor initial={map} />
    </div>
  );
}
