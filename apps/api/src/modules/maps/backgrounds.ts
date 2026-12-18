import type { Database } from '@pika-tactics/database';
import type { AssetStore } from '../../lib/asset-store';
import { ApiError } from '../../lib/errors';
import { inspectImage, type ImageInfo } from '../../lib/images';

/** Règles communes aux radars importés à la main et extraits du jeu. */
export const MAX_BACKGROUND_BYTES = 12 * 1024 * 1024;
export const BACKGROUND_SIZE = { min: 512, max: 4096 } as const;
export const BACKGROUND_TYPES = ['image/png', 'image/webp', 'image/jpeg'];

/**
 * Vérifie un radar d'après son contenu (signature binaire, pas l'extension) :
 * format reconnu, type déclaré identique au type réel, image carrée.
 */
export function validateBackground(content: Buffer, declaredMime: string | undefined): ImageInfo {
  if (content.length > MAX_BACKGROUND_BYTES) {
    throw new ApiError('PAYLOAD_TOO_LARGE', 'Image trop volumineuse');
  }
  const image = inspectImage(content);
  if (!image) {
    throw new ApiError('VALIDATION_FAILED', 'Format non reconnu : PNG, WebP ou JPEG attendu');
  }
  if (image.mime !== declaredMime) {
    throw new ApiError('VALIDATION_FAILED', 'Le type déclaré ne correspond pas au contenu');
  }
  if (
    image.width !== image.height ||
    image.width < BACKGROUND_SIZE.min ||
    image.width > BACKGROUND_SIZE.max
  ) {
    throw new ApiError(
      'VALIDATION_FAILED',
      `Image carrée de ${BACKGROUND_SIZE.min} à ${BACKGROUND_SIZE.max} px attendue`,
      { width: image.width, height: image.height },
    );
  }
  return image;
}

/** Supprime un ancien fichier de radar s'il n'est plus référencé par aucune carte. */
export async function releaseBackground(
  db: Pick<Database, 'gameMap'>,
  store: AssetStore,
  key: string | null,
): Promise<void> {
  if (!key) return;
  const stillUsed = await db.gameMap.count({
    where: { OR: [{ backgroundKey: key }, { lowerKey: key }] },
  });
  if (stillUsed === 0) await store.remove(key);
}
