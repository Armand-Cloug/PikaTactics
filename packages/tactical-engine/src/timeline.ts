import { addElement, isEditableLayer } from './commands';
import {
  ANIMATED_TYPES,
  DOCUMENT_LIMITS,
  clampCoordinate,
  createId,
  createPhase,
  type BoardDocument,
  type BoardElement,
  type Branch,
  type Keyframe,
  type MapLevel,
  type Phase,
} from './document';

export { copyKeyframes, mapAllPhases, pruneKeyframes } from './keyframe-utils';

/**
 * Timeline (ADR 0013) : fonctions pures sur les phases, images clés et
 * variantes.
 *
 * L'état à la phase k = éléments de base ⊕ images clés des phases 0..k (la
 * plus récente l'emporte). Une phase sans image clé « tient » donc l'état de
 * la précédente. Les tracés et grenades ne bougent pas d'une phase à l'autre
 * (ils peuvent seulement apparaître, disparaître ou changer d'étage).
 *
 * Une variante part d'une phase de la ligne principale : sa « piste » est la
 * ligne principale jusqu'à cette phase incluse, puis ses propres phases. Les
 * index de phase des fonctions ci-dessous sont des index dans la piste
 * (`branchId` null : ligne principale).
 */

/** Élément tel qu'affiché à une phase donnée. */
export type SceneElement = BoardElement & {
  /** Masqué à cette phase (affiché en filigrane dans l'éditeur). */
  hidden: boolean;
  /** Opacité pendant une transition (1 hors animation). */
  opacity: number;
  /** Étage à cette phase. */
  level: MapLevel;
};

export interface Track {
  /** Variante affichée (null : ligne principale). */
  branch: Branch | null;
  phases: Phase[];
  /** Nombre de phases de tête communes avec la ligne principale. */
  shared: number;
}

export function isAnimatedType(type: BoardElement['type']): boolean {
  return (ANIMATED_TYPES as readonly string[]).includes(type);
}

/** Piste d'une variante (ou ligne principale si `branchId` est inconnu ou null). */
export function getTrack(document: BoardDocument, branchId: string | null = null): Track {
  const branch = branchId ? document.branches.find((item) => item.id === branchId) : undefined;
  const origin = branch
    ? document.phases.findIndex((phase) => phase.id === branch.fromPhaseId)
    : -1;
  if (!branch || origin < 0) {
    return { branch: null, phases: document.phases, shared: document.phases.length };
  }
  return {
    branch,
    phases: [...document.phases.slice(0, origin + 1), ...branch.phases],
    shared: origin + 1,
  };
}

function clampIndex(length: number, index: number): number {
  return Math.min(Math.max(0, Math.trunc(index)), length - 1);
}

function replaceBranch(document: BoardDocument, branch: Branch): BoardDocument {
  return {
    ...document,
    branches: document.branches.map((item) => (item.id === branch.id ? branch : item)),
  };
}

/**
 * Applique une modification d'images clés (ou d'éléments) à la piste d'une
 * variante : l'édition se fait sur un document dont `phases` est la piste,
 * puis les phases communes retournent à la ligne principale et les autres à
 * la variante. L'édition ne doit ni ajouter, ni retirer, ni réordonner de
 * phase.
 */
function editTrack(
  document: BoardDocument,
  branchId: string | null,
  edit: (view: BoardDocument) => BoardDocument,
): BoardDocument {
  const track = getTrack(document, branchId);
  if (!track.branch) return edit(document);
  const view = { ...document, phases: track.phases };
  const next = edit(view);
  if (next === view) return document;
  const phases = [...next.phases.slice(0, track.shared), ...document.phases.slice(track.shared)];
  return replaceBranch(
    { ...next, phases, branches: document.branches },
    { ...track.branch, phases: next.phases.slice(track.shared) },
  );
}

function applyKeyframe(element: SceneElement, keyframe: Keyframe | undefined): SceneElement {
  if (!keyframe) return element;
  let next = element;
  if (keyframe.hidden !== undefined && keyframe.hidden !== next.hidden) {
    next = { ...next, hidden: keyframe.hidden };
  }
  if (keyframe.level !== undefined && keyframe.level !== next.level) {
    next = { ...next, level: keyframe.level };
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

function resolvePhases(
  elements: readonly BoardElement[],
  phases: readonly Phase[],
  last: number,
): SceneElement[] {
  return elements.map((element) => {
    let scene: SceneElement = {
      ...element,
      hidden: false,
      opacity: 1,
      level: element.level ?? 'main',
    };
    for (let index = 0; index <= last; index += 1) {
      scene = applyKeyframe(scene, phases[index]?.keyframes[element.id]);
    }
    return scene;
  });
}

/** État de chaque élément à la phase demandée de la piste. */
export function resolveScene(
  document: BoardDocument,
  phaseIndex: number,
  branchId: string | null = null,
): SceneElement[] {
  const { phases } = getTrack(document, branchId);
  return resolvePhases(document.elements, phases, clampIndex(phases.length, phaseIndex));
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
 * précédente de la piste), `progress` de 0 à 1. Positions et orientations
 * interpolées ; les éléments qui apparaissent ou disparaissent changent
 * d'opacité ; un changement d'étage se fait en fondu à mi-parcours.
 */
export function interpolateScene(
  document: BoardDocument,
  toIndex: number,
  progress: number,
  branchId: string | null = null,
): SceneElement[] {
  const { phases } = getTrack(document, branchId);
  const target = clampIndex(phases.length, toIndex);
  const to = resolvePhases(document.elements, phases, target);
  if (target === 0) return to;
  const from = resolvePhases(document.elements, phases, target - 1);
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
    if (start.level !== end.level && !start.hidden && !end.hidden) {
      element =
        t < 0.5
          ? { ...element, level: start.level, opacity: 1 - 2 * t }
          : { ...element, level: end.level, opacity: 2 * t - 1 };
    }
    return element;
  });
}

/** Durée de lecture de la phase `fromIndex` jusqu'à la fin de la piste (ms). */
export function playbackDuration(
  document: BoardDocument,
  fromIndex = 0,
  branchId: string | null = null,
): number {
  const { phases } = getTrack(document, branchId);
  return phases
    .slice(clampIndex(phases.length, fromIndex) + 1)
    .reduce((total, phase) => total + phase.duration, 0);
}

// ─── Phases ──────────────────────────────────────────────────────────────────

function locatePhase(
  document: BoardDocument,
  id: string,
): { branch: Branch | null; index: number } | null {
  const index = document.phases.findIndex((phase) => phase.id === id);
  if (index >= 0) return { branch: null, index };
  for (const branch of document.branches) {
    const position = branch.phases.findIndex((phase) => phase.id === id);
    if (position >= 0) return { branch, index: position };
  }
  return null;
}

function setPhases(document: BoardDocument, branch: Branch | null, phases: Phase[]) {
  return branch ? replaceBranch(document, { ...branch, phases }) : { ...document, phases };
}

/**
 * Ajoute une phase après `afterIndex` dans la piste (même état que la phase
 * d'origine). Après une phase commune, la phase rejoint la ligne principale ;
 * après la phase de départ ou une phase de la variante, elle rejoint la
 * variante.
 */
export function addPhase(
  document: BoardDocument,
  afterIndex: number,
  name: string,
  branchId: string | null = null,
): { document: BoardDocument; index: number } {
  const track = getTrack(document, branchId);
  const after = clampIndex(track.phases.length, afterIndex);
  const inBranch = track.branch !== null && after >= track.shared - 1;
  const target = inBranch && track.branch ? track.branch.phases : document.phases;
  if (target.length >= DOCUMENT_LIMITS.phases) return { document, index: after };
  const phases = [...target];
  phases.splice(inBranch ? after - track.shared + 1 : after + 1, 0, createPhase(name));
  return {
    document: setPhases(document, inBranch ? track.branch : null, phases),
    index: after + 1,
  };
}

export function updatePhase(
  document: BoardDocument,
  id: string,
  patch: Partial<Pick<Phase, 'name' | 'duration' | 'notes'>>,
): BoardDocument {
  const location = locatePhase(document, id);
  if (!location) return document;
  const list = location.branch ? location.branch.phases : document.phases;
  const phase = list[location.index];
  if (!phase) return document;
  const next = { ...phase, ...patch };
  if (next.name === phase.name && next.duration === phase.duration && next.notes === phase.notes) {
    return document;
  }
  const phases = [...list];
  phases[location.index] = next;
  return setPhases(document, location.branch, phases);
}

/** Phase de départ d'au moins une variante (non supprimable). */
export function isBranchOrigin(document: BoardDocument, id: string): boolean {
  return document.branches.some((branch) => branch.fromPhaseId === id);
}

/**
 * Supprime une phase. Ses images clés sont reportées sur la phase suivante
 * de la même liste (dont les valeurs l'emportent) : les états suivants ne
 * changent pas. Refusé pour la dernière phase d'une liste et pour la phase
 * de départ d'une variante.
 */
export function removePhase(document: BoardDocument, id: string): BoardDocument {
  const location = locatePhase(document, id);
  if (!location || isBranchOrigin(document, id)) return document;
  const list = location.branch ? location.branch.phases : document.phases;
  if (list.length <= 1) return document;
  const removed = list[location.index];
  const phases = list.filter((phase) => phase.id !== id);
  const next = phases[location.index];
  if (removed && next) {
    const keyframes: Record<string, Keyframe> = { ...removed.keyframes };
    for (const [elementId, keyframe] of Object.entries(next.keyframes)) {
      keyframes[elementId] = { ...keyframes[elementId], ...keyframe };
    }
    phases[location.index] = { ...next, keyframes };
  }
  return setPhases(document, location.branch, phases);
}

/**
 * Déplace une phase d'un cran dans sa liste (ligne principale ou variante).
 * Les images clés restent attachées à leur phase ; une variante suit sa
 * phase de départ.
 */
export function movePhase(
  document: BoardDocument,
  id: string,
  direction: 'left' | 'right',
): BoardDocument {
  const location = locatePhase(document, id);
  if (!location) return document;
  const list = location.branch ? location.branch.phases : document.phases;
  const target = direction === 'right' ? location.index + 1 : location.index - 1;
  if (target < 0 || target >= list.length) return document;
  const phases = [...list];
  const [phase] = phases.splice(location.index, 1);
  if (!phase) return document;
  phases.splice(target, 0, phase);
  return setPhases(document, location.branch, phases);
}

// ─── Variantes ───────────────────────────────────────────────────────────────

/**
 * Crée une variante à partir d'une phase de la ligne principale, avec une
 * première phase vide (même état que la phase de départ).
 */
export function addBranch(
  document: BoardDocument,
  fromPhaseId: string,
  name: string,
  phaseName: string,
): { document: BoardDocument; branchId: string | null } {
  if (
    document.branches.length >= DOCUMENT_LIMITS.branches ||
    !document.phases.some((phase) => phase.id === fromPhaseId)
  ) {
    return { document, branchId: null };
  }
  const branch: Branch = { id: createId(), name, fromPhaseId, phases: [createPhase(phaseName)] };
  return {
    document: { ...document, branches: [...document.branches, branch] },
    branchId: branch.id,
  };
}

export function renameBranch(document: BoardDocument, id: string, name: string): BoardDocument {
  const branch = document.branches.find((item) => item.id === id);
  if (!branch || branch.name === name) return document;
  return replaceBranch(document, { ...branch, name });
}

export function removeBranch(document: BoardDocument, id: string): BoardDocument {
  const branches = document.branches.filter((branch) => branch.id !== id);
  return branches.length === document.branches.length ? document : { ...document, branches };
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

function editableIds(document: BoardDocument, ids: readonly string[]): Set<string> {
  return new Set(
    ids.filter((id) => {
      const element = document.elements.find((item) => item.id === id);
      return element && isEditableLayer(document, element.layerId);
    }),
  );
}

/**
 * Déplacements par élément à une phase. Phase 0, tracés et grenades : l'état
 * de base change (toutes les phases). Autres éléments, phase > 0 : image clé
 * de position à cette phase.
 */
export function moveAtPhase(
  document: BoardDocument,
  phaseIndex: number,
  moves: ReadonlyMap<string, { dx: number; dy: number }>,
  branchId: string | null = null,
): BoardDocument {
  return editTrack(document, branchId, (view) => {
    const index = clampIndex(view.phases.length, phaseIndex);
    const allowed = editableIds(view, [...moves.keys()]);
    if (allowed.size === 0) return view;
    const scene = new Map(
      resolvePhases(view.elements, view.phases, index).map((element) => [element.id, element]),
    );
    let elements = view.elements;
    let phase = view.phases[index];
    if (!phase) return view;
    let changed = false;
    for (const id of allowed) {
      const delta = moves.get(id);
      const element = view.elements.find((item) => item.id === id);
      const current = scene.get(id);
      if (!delta || !element || !current || (delta.dx === 0 && delta.dy === 0)) continue;
      changed = true;
      if (index === 0 || !isAnimatedType(element.type)) {
        elements = elements.map((item) =>
          item.id === id ? translateBase(item, delta.dx, delta.dy) : item,
        );
        if (index === 0) {
          // Phase 0 : la position de base fait foi.
          phase = withKeyframe(phase, id, ({ x: _x, y: _y, ...rest }) => rest);
        }
      } else if ('x' in current) {
        const x = clampCoordinate(current.x + delta.dx);
        const y = clampCoordinate(current.y + delta.dy);
        phase = withKeyframe(phase, id, (keyframe) => ({ ...keyframe, x, y }));
      }
    }
    return changed ? replacePhase({ ...view, elements }, index, phase) : view;
  });
}

/** Déplacement identique de plusieurs éléments à une phase. */
export function translateAtPhase(
  document: BoardDocument,
  phaseIndex: number,
  ids: readonly string[],
  dx: number,
  dy: number,
  branchId: string | null = null,
): BoardDocument {
  if (ids.length === 0 || (dx === 0 && dy === 0)) return document;
  return moveAtPhase(document, phaseIndex, new Map(ids.map((id) => [id, { dx, dy }])), branchId);
}

/** Orientation d'un joueur à une phase (base en phase 0, image clé ensuite). */
export function setRotationAtPhase(
  document: BoardDocument,
  phaseIndex: number,
  id: string,
  rotation: number | null,
  branchId: string | null = null,
): BoardDocument {
  return editTrack(document, branchId, (view) => {
    const index = clampIndex(view.phases.length, phaseIndex);
    const element = view.elements.find((item) => item.id === id);
    if (!element || element.type !== 'player' || !isEditableLayer(view, element.layerId)) {
      return view;
    }
    const phase = view.phases[index];
    if (!phase) return view;
    if (index === 0) {
      const elements = view.elements.map((item) =>
        item.id === id ? { ...element, rotation } : item,
      );
      const cleaned = withKeyframe(phase, id, ({ rotation: _rotation, ...rest }) => rest);
      return replacePhase({ ...view, elements }, 0, cleaned);
    }
    return replacePhase(
      view,
      index,
      withKeyframe(phase, id, (keyframe) => ({ ...keyframe, rotation })),
    );
  });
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
  branchId: string | null = null,
): BoardDocument {
  return editTrack(document, branchId, (view) => {
    const index = clampIndex(view.phases.length, phaseIndex);
    const inherited = new Map(
      index === 0
        ? view.elements.map((element) => [element.id, false] as const)
        : resolvePhases(view.elements, view.phases, index - 1).map(
            (element) => [element.id, element.hidden] as const,
          ),
    );
    let phase = view.phases[index];
    if (!phase) return view;
    for (const id of editableIds(view, ids)) {
      const same = inherited.get(id) === hidden;
      phase = withKeyframe(phase, id, (keyframe) => ({
        ...keyframe,
        hidden: same ? undefined : hidden,
      }));
    }
    return JSON.stringify(phase) === JSON.stringify(view.phases[index])
      ? view
      : replacePhase(view, index, phase);
  });
}

/**
 * Étage d'éléments à partir d'une phase : état de base en phase 0, image clé
 * ensuite (rien si identique à l'étage hérité).
 */
export function setLevelAtPhase(
  document: BoardDocument,
  phaseIndex: number,
  ids: readonly string[],
  level: MapLevel,
  branchId: string | null = null,
): BoardDocument {
  return editTrack(document, branchId, (view) => {
    const index = clampIndex(view.phases.length, phaseIndex);
    const allowed = editableIds(view, ids);
    if (allowed.size === 0) return view;
    let elements = view.elements;
    let phase = view.phases[index];
    if (!phase) return view;
    if (index === 0) {
      elements = elements.map((element) => {
        if (!allowed.has(element.id) || (element.level ?? 'main') === level) return element;
        const { level: _level, ...rest } = element;
        return (level === 'main' ? rest : { ...rest, level }) as BoardElement;
      });
      for (const id of allowed) {
        phase = withKeyframe(phase, id, ({ level: _level, ...rest }) => rest);
      }
    } else {
      const inherited = new Map(
        resolvePhases(view.elements, view.phases, index - 1).map(
          (element) => [element.id, element.level] as const,
        ),
      );
      for (const id of allowed) {
        const same = inherited.get(id) === level;
        phase = withKeyframe(phase, id, (keyframe) => ({
          ...keyframe,
          level: same ? undefined : level,
        }));
      }
    }
    const next = replacePhase({ ...view, elements }, index, phase);
    return JSON.stringify(next) === JSON.stringify(view) ? view : next;
  });
}

/**
 * Ajoute un élément depuis une phase. Depuis la phase k > 0, il est masqué
 * avant k : il « apparaît » à la phase où il a été posé (dans une variante, il
 * n'apparaît que dans celle-ci).
 */
export function addElementAtPhase(
  document: BoardDocument,
  phaseIndex: number,
  element: BoardElement,
  branchId: string | null = null,
): BoardDocument {
  const added = addElement(document, element);
  if (added === document) return document;
  const index = clampIndex(getTrack(added, branchId).phases.length, phaseIndex);
  if (index === 0) return added;
  return setHiddenAtPhase(
    setHiddenAtPhase(added, 0, [element.id], true, branchId),
    index,
    [element.id],
    false,
    branchId,
  );
}

/** Retire les images clés d'éléments à une phase (retour à l'état hérité). */
export function clearKeyframes(
  document: BoardDocument,
  phaseIndex: number,
  ids: readonly string[],
  branchId: string | null = null,
): BoardDocument {
  return editTrack(document, branchId, (view) => {
    const index = clampIndex(view.phases.length, phaseIndex);
    const phase = view.phases[index];
    if (!phase || !ids.some((id) => id in phase.keyframes)) return view;
    const remove = new Set(ids);
    const keyframes = Object.fromEntries(
      Object.entries(phase.keyframes).filter(([id]) => !remove.has(id)),
    );
    return replacePhase(view, index, { ...phase, keyframes });
  });
}

/** L'élément a-t-il une image clé à cette phase de la piste ? */
export function hasKeyframe(
  document: BoardDocument,
  phaseIndex: number,
  id: string,
  branchId: string | null = null,
): boolean {
  const { phases } = getTrack(document, branchId);
  return Boolean(phases[clampIndex(phases.length, phaseIndex)]?.keyframes[id]);
}
