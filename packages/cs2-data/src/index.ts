import { devTrainingGrounds } from './maps/dev-training-grounds';
import { mapDefinitionSchema, type MapDefinition } from './schema';

export * from './schema';

/**
 * Cartes disponibles. Aucune carte officielle n'est incluse tant que les
 * droits de diffusion de son fond n'ont pas été vérifiés (voir
 * docs/specifications/tactical-board-v0.2.md).
 */
export const MAPS: readonly MapDefinition[] = [devTrainingGrounds];

export function getMap(id: string): MapDefinition | undefined {
  return MAPS.find((map) => map.id === id);
}

/** Valide une définition (import d'un référentiel) ; renvoie les erreurs lisibles. */
export function validateMapDefinition(
  input: unknown,
): { ok: true; map: MapDefinition } | { ok: false; errors: string[] } {
  const result = mapDefinitionSchema.safeParse(input);
  if (result.success) return { ok: true, map: result.data };
  return {
    ok: false,
    errors: result.error.issues.map(
      (issue) => `${issue.path.join('.') || '(racine)'} : ${issue.message}`,
    ),
  };
}
