import 'server-only';
import { idSchema, shareTokenSchema } from '@pika-tactics/validation';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { ApiRequestError, apiServerFetch } from './api-server';
import type {
  CommunityAuthorProfile,
  CommunityCommentView,
  MyPublication,
  PublicationDetail,
  PublicationPage,
  PublicationSummary,
} from './api-types';

/** Paramètres de recherche du catalogue, transmis tels quels à l'API (qui les valide). */
export const CATALOGUE_PARAMS = [
  'kind',
  'mapSlug',
  'side',
  'grenade',
  'language',
  'tag',
  'q',
  'sort',
  'page',
] as const;

export type CatalogueQuery = Partial<Record<(typeof CATALOGUE_PARAMS)[number], string>>;

export function readCatalogueQuery(
  input: Record<string, string | string[] | undefined>,
): CatalogueQuery {
  const query: CatalogueQuery = {};
  for (const key of CATALOGUE_PARAMS) {
    const value = input[key];
    if (typeof value === 'string' && value.trim() !== '') query[key] = value.trim().slice(0, 80);
  }
  return query;
}

export async function loadCatalogue(query: CatalogueQuery): Promise<PublicationPage | null> {
  const params = new URLSearchParams(query);
  try {
    return await apiServerFetch<PublicationPage>(`/api/v1/community/publications?${params}`);
  } catch (error) {
    // Filtre invalide (lien modifié à la main) : catalogue vide plutôt qu'une erreur.
    if (error instanceof ApiRequestError && error.status === 400) return null;
    throw error;
  }
}

/** Jeton de lien de partage valide, ou undefined. */
export function readShareToken(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' && shareTokenSchema.safeParse(value).success ? value : undefined;
}

/** Publication et commentaires, dédupliqués par requête (métadonnées + page). */
export const loadPublication = cache(async function loadPublication(
  id: string,
  token: string | undefined,
): Promise<{ publication: PublicationDetail; comments: CommunityCommentView[] }> {
  if (!idSchema.safeParse(id).success) notFound();
  const query = token ? `?k=${encodeURIComponent(token)}` : '';
  try {
    const [publication, { comments }] = await Promise.all([
      apiServerFetch<PublicationDetail>(`/api/v1/community/publications/${id}${query}`),
      apiServerFetch<{ comments: CommunityCommentView[] }>(
        `/api/v1/community/publications/${id}/comments${query}`,
      ),
    ]);
    return { publication, comments };
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 400)) {
      notFound();
    }
    throw error;
  }
});

export { loadMaps as loadMapDetails } from './academy-server';

export async function loadAuthor(id: string): Promise<CommunityAuthorProfile> {
  if (!idSchema.safeParse(id).success) notFound();
  try {
    return await apiServerFetch<CommunityAuthorProfile>(`/api/v1/community/authors/${id}`);
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 400)) {
      notFound();
    }
    throw error;
  }
}

export async function loadMine(): Promise<{
  publications: MyPublication[];
  favorites: PublicationSummary[];
}> {
  const [{ publications }, { publications: favorites }] = await Promise.all([
    apiServerFetch<{ publications: MyPublication[] }>('/api/v1/community/mine'),
    apiServerFetch<{ publications: PublicationSummary[] }>('/api/v1/community/favorites'),
  ]);
  return { publications, favorites };
}
