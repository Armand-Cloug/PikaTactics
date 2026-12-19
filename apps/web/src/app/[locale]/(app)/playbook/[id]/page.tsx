import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { PageContainer } from '@/components/layout/page-header';
import { PlaybookEditor } from '@/features/playbooks/playbook-editor';
import { enterLocale } from '@/i18n/locale';
import { ApiRequestError, apiServerFetch } from '@/lib/api-server';
import type { MapSummary, PlaybookDetail, StrategySummary, TeamSummary } from '@/lib/api-types';

async function loadPlaybook(id: string) {
  try {
    const playbook = await apiServerFetch<PlaybookDetail>(
      `/api/v1/playbooks/${encodeURIComponent(id)}`,
    );
    const spaceUrl = playbook.space.team
      ? `/api/v1/teams/${encodeURIComponent(playbook.space.team.slug)}/strategies`
      : '/api/v1/users/me/strategies';
    const [{ maps }, candidates, canShare] = await Promise.all([
      apiServerFetch<{ maps: MapSummary[] }>('/api/v1/maps'),
      playbook.permissions.edit
        ? apiServerFetch<{ strategies: StrategySummary[] }>(spaceUrl).then(
            (result) => result.strategies,
          )
        : Promise.resolve([]),
      // Publication communautaire : personnel (propriétaire) ou propriétaire / manager de l'équipe.
      playbook.space.team
        ? apiServerFetch<{ teams: TeamSummary[] }>('/api/v1/teams').then(({ teams }) =>
            teams.some(
              (team) =>
                team.slug === playbook.space.team?.slug &&
                team.myPermissions.includes('team.community.publish'),
            ),
          )
        : Promise.resolve(playbook.permissions.edit),
    ]);
    return { playbook, maps, candidates, canShare };
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 400))
      notFound();
    throw error;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const t = await getTranslations('playbooks');
  try {
    const playbook = await apiServerFetch<PlaybookDetail>(
      `/api/v1/playbooks/${encodeURIComponent(id)}`,
    );
    return { title: `${playbook.name} · ${t('title')}` };
  } catch {
    return { title: t('title') };
  }
}

export default async function PlaybookPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  await enterLocale(params);
  const { id } = await params;
  const { playbook, maps, candidates, canShare } = await loadPlaybook(id);
  return (
    <PageContainer>
      <PlaybookEditor playbook={playbook} maps={maps} candidates={candidates} canShare={canShare} />
    </PageContainer>
  );
}
