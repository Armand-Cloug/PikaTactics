import { clampCoordinate, type BoardDocument, type Phase } from './document';

/**
 * Applique `update` à toutes les phases (ligne principale et variantes) ;
 * renvoie le même document si aucune phase ne change.
 */
export function mapAllPhases(
  document: BoardDocument,
  update: (phase: Phase) => Phase,
): BoardDocument {
  let changed = false;
  const map = (phases: Phase[]) => {
    let local = false;
    const next = phases.map((phase) => {
      const result = update(phase);
      if (result !== phase) local = true;
      return result;
    });
    if (local) changed = true;
    return local ? next : phases;
  };
  const phases = map(document.phases);
  const branches = document.branches.map((branch) => {
    const branchPhases = map(branch.phases);
    return branchPhases === branch.phases ? branch : { ...branch, phases: branchPhases };
  });
  return changed ? { ...document, phases, branches } : document;
}

/** Retire des phases les images clés d'éléments qui n'existent plus. */
export function pruneKeyframes(document: BoardDocument): BoardDocument {
  const ids = new Set(document.elements.map((element) => element.id));
  return mapAllPhases(document, (phase) => {
    const entries = Object.entries(phase.keyframes);
    const kept = entries.filter(([id]) => ids.has(id));
    return kept.length === entries.length
      ? phase
      : { ...phase, keyframes: Object.fromEntries(kept) };
  });
}

/** Copie les images clés d'éléments vers leurs copies (décalage appliqué). */
export function copyKeyframes(
  document: BoardDocument,
  pairs: readonly (readonly [source: string, copy: string])[],
  offset: number,
): BoardDocument {
  if (pairs.length === 0) return document;
  return mapAllPhases(document, (phase) => {
    if (!pairs.some(([source]) => phase.keyframes[source])) return phase;
    const keyframes = { ...phase.keyframes };
    for (const [source, copy] of pairs) {
      const keyframe = phase.keyframes[source];
      if (!keyframe) continue;
      keyframes[copy] = {
        ...keyframe,
        ...(keyframe.x !== undefined ? { x: clampCoordinate(keyframe.x + offset) } : {}),
        ...(keyframe.y !== undefined ? { y: clampCoordinate(keyframe.y + offset) } : {}),
      };
    }
    return { ...phase, keyframes };
  });
}
