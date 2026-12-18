import { addElement, isEditableLayer } from './commands';
import {
  ANIMATED_TYPES,
  DOCUMENT_LIMITS,
  clampCoordinate,
  createId,
  type BoardDocument,
  type BoardElement,
  type Keyframe,
  type Phase,
} from './document';

export { copyKeyframes, pruneKeyframes } from './keyframe-utils';

/**
 * Timeline (ADR 0013) : fonctions pures sur les phases et images clés.
 *
 * L'état à la phase k = éléments de base ⊕ images clés des phases 0..k (la
 * plus récente l'emporte). Une phase sans image clé « tient » donc l'état de
 * la précédente. Les tracés et grenades ne bougent pas d'une phase à l'autre
 * (ils peuvent seulement apparaître ou disparaître).
 */

/** Élément tel qu'affiché à une phase donnée. */
export type SceneElement = BoardElement & {
  /** Masqué à cette phase (affiché en filigrane dans l'éditeur). */
  hidden: boolean;
  /** Opacité pendant une transition (1 hors animation). */
  opacity: number;
};

export function isAnimatedType(type: BoardElement['type']): boolean {
  return (ANIMATED_TYPES as readonly string[]).includes(type);
}

function clampIndex(document: BoardDocument, index: number): number {
  return Math.min(Math.max(0, Math.trunc(index)), document.phases.length - 1);
}

function applyKeyframe(element: SceneElement, keyframe: Keyframe | undefined): SceneElement {
  if (!keyframe) return element;
  let next = element;
  if (keyframe.hidden !== undefined && keyframe.hidden !== next.hidden) {
    next = { ...next, hidden: keyframe.hidden };
  }
  if (isAnimatedType(next.type) && 'x' in next) {
    if (keyframe.x !== undefined && keyframe.x !== next.x) next = { ...next, x: keyframe.x };
    if (keyframe.y !== undefined && keyframe.y !== next.y) next = { ...next, y: keyframe.y };
  }
  if (
    next.type === 'player' &&
    keyframe.rotation !== undefined &&
    keyframe.rotation !== next.rotation
  ) {
    next = { ...next, rotation: keyframe.rotation };
  }
  return next;
}

/** État de chaque élément à la phase demandée. */
export function resolveScene(document: BoardDocument, phaseIndex: number): SceneElement[] {
  const last = clampIndex(document, phaseIndex);
  return document.elements.map((element) => {
    let scene: SceneElement = { ...element, hidden: false, opacity: 1 };
    for (let index = 0; index <= last; index += 1) {
      scene = applyKeyframe(scene, document.phases[index]?.keyframes[element.id]);
    }
    return scene;
  });
}

/** Accélération puis décélération (transitions lisibles en briefing). */
export function easeInOut(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return clamped < 0.5 ? 2 * clamped * clamped : 1 - (-2 * clamped + 2) ** 2 / 2;
}

function lerp(from: number, to: number, t: number): number {
  return Math.round((from + (to - from) * t) * 10) / 10;
}

/** Interpolation angulaire par le plus court chemin (degrés 0–359). */
function lerpAngle(from: number, to: number, t: number): number {
  const delta = ((((to - from) % 360) + 540) % 360) - 180;
  return Math.round((((from + delta * t) % 360) + 360) % 360) % 360;
}

/**
 * État intermédiaire pendant la transition vers `toIndex` (depuis la phase
 * précédente), `progress` de 0 à 1. Positions et orientations interpolées ;
 * les éléments qui apparaissent ou disparaissent changent d'opacité.
 */
export function interpolateScene(
  document: BoardDocument,
  toIndex: number,
  progress: number,
): SceneElement[] {
  const target = clampIndex(document, toIndex);
  const to = resolveScene(document, target);
  if (target === 0) return to;
  const from = resolveScene(document, target - 1);
  const t = easeInOut(progress);
  return to.map((end, index) => {
    const start = from[index];
    if (!start) return end;
    let element: SceneElement = end;
    if (isAnimatedType(end.type) && 'x' in end && 'x' in start) {
      element = {
        ...element,
        x: lerp(start.x, end.x, t),
        y: lerp(start.y, end.y, t),
      } as SceneElement;
    }
    if (element.type === 'player' && start.type === 'player') {
      const a = start.rotation;
      const b = end.type === 'player' ? end.rotation : null;
      const rotation = a !== null && b !== null ? lerpAngle(a, b, t) : t < 0.5 ? a : b;
      element = { ...element, rotation };
    }
    if (start.hidden !== end.hidden) {
      // Apparition : fondu entrant ; disparition : fondu sortant.
      element = { ...element, hidden: false, opacity: end.hidden ? 1 - t : t };
    }
    return element;
  });
}

/** Durée totale de lecture de la phase `fromIndex` jusqu'à la dernière (ms). */
export function playbackDuration(document: BoardDocument, fromIndex = 0): number {
  return document.phases
    .slice(clampIndex(document, fromIndex) + 1)
    .reduce((total, phase) => total + phase.duration, 0);
}

// ─── Phases ──────────────────────────────────────────────────────────────────

/** Ajoute une phase après `afterIndex` (même état que la phase d'origine). */
export function addPhase(
  document: BoardDocument,
  afterIndex: number,
  name: string,
): { document: BoardDocument; index: number } {
  if (document.phases.length >= DOCUMENT_LIMITS.phases) return { document, index: afterIndex };
  const index = clampIndex(document, afterIndex) + 1;
  const phase: Phase = {
    id: createId(),
    name,
    duration: DOCUMENT_LIMITS.phaseDuration.default,
    notes: '',
    keyframes: {},
  };
  const phases = [...document.phases];
  phases.splice(index, 0, phase);
  return { document: { ...document, phases }, index };
}

export function updatePhase(
  document: BoardDocument,
  id: string,
  patch: Partial<Pick<Phase, 'name' | 'duration' | 'notes'>>,
): BoardDocument {
  let changed = false;
  const phases = document.phases.map((phase) => {
    if (phase.id !== id) return phase;
    const next = { ...phase, ...patch };
    changed =
      next.name !== phase.name || next.duration !== phase.duration || next.notes !== phase.notes;
    return changed ? next : phase;
  });
  return changed ? { ...document, phases } : document;
}

/**
 * Supprime une phase (la dernière restante est conservée). Ses images clés
 * sont reportées sur la phase suivante (dont les valeurs l'emportent) : les
 * états des phases suivantes ne changent pas.
 */
export function removePhase(document: BoardDocument, id: string): BoardDocument {
  const index = document.phases.findIndex((phase) => phase.id === id);
  if (index < 0 || document.phases.length <= 1) return document;
  const removed = document.phases[index];
  const phases = document.phases.filter((phase) => phase.id !== id);
  const next = phases[index];
  if (removed && next) {
    const keyframes: Record<string, Keyframe> = { ...removed.keyframes };
    for (const [elementId, keyframe] of Object.entries(next.keyframes)) {
      keyframes[elementId] = { ...keyframes[elementId], ...keyframe };
    }
    phases[index] = { ...next, keyframes };
  }
  return { ...document, phases };
}

/**
 * Déplace une phase d'un cran. Les images clés restent attachées à leur phase ;
 * l'ordre des étapes change, donc les états qui en dépendent aussi.
 */
export function movePhase(
  document: BoardDocument,
  id: string,
  direction: 'left' | 'right',
): BoardDocument {
  const index = document.phases.findIndex((phase) => phase.id === id);
  const target = direction === 'right' ? index + 1 : index - 1;
  if (index < 0 || target < 0 || target >= document.phases.length) return document;
  const phases = [...document.phases];
  const [phase] = phases.splice(index, 1);
  if (!phase) return document;
  phases.splice(target, 0, phase);
  return { ...document, phases };
}

// ─── Images clés ─────────────────────────────────────────────────────────────

function withKeyframe(
  phase: Phase,
  elementId: string,
  update: (current: Keyframe) => Keyframe,
): Phase {
  const current = phase.keyframes[elementId] ?? {};
  const next = update(current);
  const cleaned = Object.fromEntries(
    Object.entries(next).filter(([, value]) => value !== undefined),
  ) as Keyframe;
  const others = Object.entries(phase.keyframes).filter(([id]) => id !== elementId);
  const keyframes: Record<string, Keyframe> = Object.fromEntries(
    Object.keys(cleaned).length === 0 ? others : [...others, [elementId, cleaned]],
  );
  return { ...phase, keyframes };
}

function replacePhase(document: BoardDocument, index: number, phase: Phase): BoardDocument {
  const phases = [...document.phases];
  phases[index] = phase;
  return { ...document, phases };
}

function translateBase(element: BoardElement, dx: number, dy: number): BoardElement {
  switch (element.type) {
    case 'path':
      return {
        ...element,
        points: element.points.map((value, index) =>
          clampCoordinate(value + (index % 2 === 0 ? dx : dy)),
        ),
      };
    case 'grenade':
      return {
        ...element,
        x: clampCoordinate(element.x + dx),
        y: clampCoordinate(element.y + dy),
        from: element.from
          ? { x: clampCoordinate(element.from.x + dx), y: clampCoordinate(element.from.y + dy) }
          : null,
      };
    default:
      return { ...element, x: clampCoordinate(element.x + dx), y: clampCoordinate(element.y + dy) };
  }
}

/**
 * Déplacement à une phase donnée. Phase 0, tracés et grenades : l'état de
 * base change (toutes les phases). Autres éléments, phase > 0 : image clé de
 * position à cette phase.
 */
export function translateAtPhase(
  document: BoardDocument,
  phaseIndex: number,
  ids: readonly string[],
  dx: number,
  dy: number,
): BoardDocument {
  if (ids.length === 0 || (dx === 0 && dy === 0)) return document;
  const index = clampIndex(document, phaseIndex);
  const move = new Set(
    ids.filter((id) => {
      const element = document.elements.find((item) => item.id === id);
      return element && isEditableLayer(document, element.layerId);
    }),
  );
  if (move.size === 0) return document;
  const scene = new Map(resolveScene(document, index).map((element) => [element.id, element]));
  let elements = document.elements;
  let phase = document.phases[index];
  if (!phase) return document;
  for (const id of move) {
    const element = document.elements.find((item) => item.id === id);
    const current = scene.get(id);
    if (!element || !current) continue;
    if (index === 0 || !isAnimatedType(element.type)) {
      elements = elements.map((item) => (item.id === id ? translateBase(item, dx, dy) : item));
      if (index === 0) {
        // Phase 0 : la position de base fait foi.
        phase = withKeyframe(phase, id, ({ x: _x, y: _y, ...rest }) => rest);
      }
    } else if ('x' in current) {
      const x = clampCoordinate(current.x + dx);
      const y = clampCoordinate(current.y + dy);
      phase = withKeyframe(phase, id, (keyframe) => ({ ...keyframe, x, y }));
    }
  }
  return replacePhase({ ...document, elements }, index, phase);
}

/** Orientation d'un joueur à une phase (base en phase 0, image clé ensuite). */
export function setRotationAtPhase(
  document: BoardDocument,
  phaseIndex: number,
  id: string,
  rotation: number | null,
): BoardDocument {
  const index = clampIndex(document, phaseIndex);
  const element = document.elements.find((item) => item.id === id);
  if (!element || element.type !== 'player' || !isEditableLayer(document, element.layerId)) {
    return document;
  }
  const phase = document.phases[index];
  if (!phase) return document;
  if (index === 0) {
    const elements = document.elements.map((item) =>
      item.id === id ? { ...element, rotation } : item,
    );
    const cleaned = withKeyframe(phase, id, ({ rotation: _rotation, ...rest }) => rest);
    return replacePhase({ ...document, elements }, 0, cleaned);
  }
  return replacePhase(
    document,
    index,
    withKeyframe(phase, id, (keyframe) => ({ ...keyframe, rotation })),
  );
}

/**
 * Masque ou affiche des éléments à partir d'une phase. Une valeur identique à
 * celle héritée de la phase précédente n'est pas enregistrée.
 */
export function setHiddenAtPhase(
  document: BoardDocument,
  phaseIndex: number,
  ids: readonly string[],
  hidden: boolean,
): BoardDocument {
  const index = clampIndex(document, phaseIndex);
  const inherited = new Map(
    index === 0
      ? document.elements.map((element) => [element.id, false] as const)
      : resolveScene(document, index - 1).map((element) => [element.id, element.hidden] as const),
  );
  let phase = document.phases[index];
  if (!phase) return document;
  for (const id of ids) {
    const element = document.elements.find((item) => item.id === id);
    if (!element || !isEditableLayer(document, element.layerId)) continue;
    const same = inherited.get(id) === hidden;
    phase = withKeyframe(phase, id, (keyframe) => ({
      ...keyframe,
      hidden: same ? undefined : hidden,
    }));
  }
  const next = replacePhase(document, index, phase);
  return JSON.stringify(next.phases[index]) === JSON.stringify(document.phases[index])
    ? document
    : next;
}

/**
 * Ajoute un élément depuis une phase. Depuis la phase k > 0, il est masqué
 * avant k : il « apparaît » à la phase où il a été posé.
 */
export function addElementAtPhase(
  document: BoardDocument,
  phaseIndex: number,
  element: BoardElement,
): BoardDocument {
  const added = addElement(document, element);
  if (added === document) return document;
  const index = clampIndex(added, phaseIndex);
  if (index === 0) return added;
  return setHiddenAtPhase(
    setHiddenAtPhase(added, 0, [element.id], true),
    index,
    [element.id],
    false,
  );
}

/** Retire les images clés d'éléments à une phase (retour à l'état hérité). */
export function clearKeyframes(
  document: BoardDocument,
  phaseIndex: number,
  ids: readonly string[],
): BoardDocument {
  const index = clampIndex(document, phaseIndex);
  const phase = document.phases[index];
  if (!phase || !ids.some((id) => id in phase.keyframes)) return document;
  const remove = new Set(ids);
  const keyframes = Object.fromEntries(
    Object.entries(phase.keyframes).filter(([id]) => !remove.has(id)),
  );
  return replacePhase(document, index, { ...phase, keyframes });
}

/** L'élément a-t-il une image clé à cette phase ? */
export function hasKeyframe(document: BoardDocument, phaseIndex: number, id: string): boolean {
  return Boolean(document.phases[clampIndex(document, phaseIndex)]?.keyframes[id]);
}
