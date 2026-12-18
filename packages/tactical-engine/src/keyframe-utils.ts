import { clampCoordinate, type BoardDocument } from './document';

/** Retire des phases les images clés d'éléments qui n'existent plus. */
export function pruneKeyframes(document: BoardDocument): BoardDocument {
  const ids = new Set(document.elements.map((element) => element.id));
  let changed = false;
  const phases = document.phases.map((phase) => {
    const entries = Object.entries(phase.keyframes);
    const kept = entries.filter(([id]) => ids.has(id));
    if (kept.length === entries.length) return phase;
    changed = true;
    return { ...phase, keyframes: Object.fromEntries(kept) };
  });
  return changed ? { ...document, phases } : document;
}

/** Copie les images clés d'éléments vers leurs copies (décalage appliqué). */
export function copyKeyframes(
  document: BoardDocument,
  pairs: readonly (readonly [source: string, copy: string])[],
  offset: number,
): BoardDocument {
  if (pairs.length === 0) return document;
  let changed = false;
  const phases = document.phases.map((phase) => {
    const keyframes = { ...phase.keyframes };
    for (const [source, copy] of pairs) {
      const keyframe = phase.keyframes[source];
      if (!keyframe) continue;
      changed = true;
      keyframes[copy] = {
        ...keyframe,
        ...(keyframe.x !== undefined ? { x: clampCoordinate(keyframe.x + offset) } : {}),
        ...(keyframe.y !== undefined ? { y: clampCoordinate(keyframe.y + offset) } : {}),
      };
    }
    return { ...phase, keyframes };
  });
  return changed ? { ...document, phases } : document;
}
