import {
  DOCUMENT_LIMITS,
  clampCoordinate,
  createId,
  type BoardDocument,
  type BoardElement,
  type Layer,
  type Side,
} from './document';
import { copyKeyframes, pruneKeyframes } from './keyframe-utils';

/**
 * Commandes pures : chaque fonction retourne un nouveau document (jamais de
 * mutation), ou le même objet si rien ne change. L'historique conserve ainsi
 * des instantanés partagés à moindre coût.
 */

type DistributivePatch<T> = T extends unknown ? Partial<Omit<T, 'id' | 'type'>> : never;
/** Modification partielle d'un élément (le type et l'identifiant sont fixes). */
export type ElementPatch = DistributivePatch<BoardElement>;

export function getLayer(document: BoardDocument, layerId: string): Layer | undefined {
  return document.layers.find((layer) => layer.id === layerId);
}

export function isEditableLayer(document: BoardDocument, layerId: string): boolean {
  const layer = getLayer(document, layerId);
  return Boolean(layer && layer.visible && !layer.locked);
}

export function addElement(document: BoardDocument, element: BoardElement): BoardDocument {
  if (document.elements.length >= DOCUMENT_LIMITS.elements) return document;
  if (!isEditableLayer(document, element.layerId)) return document;
  return { ...document, elements: [...document.elements, element] };
}

export function updateElement(
  document: BoardDocument,
  id: string,
  patch: ElementPatch,
): BoardDocument {
  let changed = false;
  const elements = document.elements.map((element) => {
    if (element.id !== id) return element;
    const next = { ...element, ...patch } as BoardElement;
    changed = Object.keys(patch).some(
      (key) =>
        JSON.stringify(next[key as keyof BoardElement]) !==
        JSON.stringify(element[key as keyof BoardElement]),
    );
    return changed ? next : element;
  });
  return changed ? { ...document, elements } : document;
}

export function removeElements(document: BoardDocument, ids: readonly string[]): BoardDocument {
  if (ids.length === 0) return document;
  const remove = new Set(ids);
  const elements = document.elements.filter((element) => !remove.has(element.id));
  return elements.length === document.elements.length
    ? document
    : pruneKeyframes({ ...document, elements });
}

function translate(element: BoardElement, dx: number, dy: number): BoardElement {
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

/** Déplace des éléments (calques verrouillés ou masqués exclus). */
export function translateElements(
  document: BoardDocument,
  ids: readonly string[],
  dx: number,
  dy: number,
): BoardDocument {
  if (ids.length === 0 || (dx === 0 && dy === 0)) return document;
  const move = new Set(ids);
  let changed = false;
  const elements = document.elements.map((element) => {
    if (!move.has(element.id) || !isEditableLayer(document, element.layerId)) return element;
    changed = true;
    return translate(element, dx, dy);
  });
  return changed ? { ...document, elements } : document;
}

/** Duplique des éléments avec un décalage ; retourne les nouveaux identifiants. */
export function duplicateElements(
  document: BoardDocument,
  ids: readonly string[],
  offset = 24,
): { document: BoardDocument; ids: string[] } {
  const source = document.elements.filter(
    (element) => ids.includes(element.id) && isEditableLayer(document, element.layerId),
  );
  const room = DOCUMENT_LIMITS.elements - document.elements.length;
  const pairs = source
    .slice(0, Math.max(0, room))
    .map(
      (element) => [element, { ...translate(element, offset, offset), id: createId() }] as const,
    );
  if (pairs.length === 0) return { document, ids: [] };
  const copies = pairs.map(([, copy]) => copy);
  return {
    document: copyKeyframes(
      { ...document, elements: [...document.elements, ...copies] },
      pairs.map(([element, copy]) => [element.id, copy.id] as const),
      offset,
    ),
    ids: copies.map((copy) => copy.id),
  };
}

/** Premier plan / arrière-plan au sein du calque. */
export function reorderElement(
  document: BoardDocument,
  id: string,
  position: 'front' | 'back',
): BoardDocument {
  const element = document.elements.find((item) => item.id === id);
  if (!element) return document;
  const others = document.elements.filter((item) => item.id !== id);
  const elements = position === 'front' ? [...others, element] : [element, ...others];
  return elements.every((item, index) => item === document.elements[index])
    ? document
    : { ...document, elements };
}

export function addLayer(document: BoardDocument, name: string): BoardDocument {
  if (document.layers.length >= DOCUMENT_LIMITS.layers) return document;
  return {
    ...document,
    layers: [...document.layers, { id: createId(), name, visible: true, locked: false }],
  };
}

export function updateLayer(
  document: BoardDocument,
  id: string,
  patch: Partial<Omit<Layer, 'id'>>,
): BoardDocument {
  let changed = false;
  const layers = document.layers.map((layer) => {
    if (layer.id !== id) return layer;
    const next = { ...layer, ...patch };
    changed =
      next.name !== layer.name || next.visible !== layer.visible || next.locked !== layer.locked;
    return changed ? next : layer;
  });
  return changed ? { ...document, layers } : document;
}

/** Supprime un calque et ses éléments (le dernier calque est conservé). */
export function removeLayer(document: BoardDocument, id: string): BoardDocument {
  if (document.layers.length <= 1 || !getLayer(document, id)) return document;
  return pruneKeyframes({
    ...document,
    layers: document.layers.filter((layer) => layer.id !== id),
    elements: document.elements.filter((element) => element.layerId !== id),
  });
}

/** Monte (vers le dessus) ou descend un calque dans l'ordre d'affichage. */
export function moveLayer(
  document: BoardDocument,
  id: string,
  direction: 'up' | 'down',
): BoardDocument {
  const index = document.layers.findIndex((layer) => layer.id === id);
  const target = direction === 'up' ? index + 1 : index - 1;
  if (index < 0 || target < 0 || target >= document.layers.length) return document;
  const layers = [...document.layers];
  const [layer] = layers.splice(index, 1);
  if (!layer) return document;
  layers.splice(target, 0, layer);
  return { ...document, layers };
}

/** Plus petit numéro libre de 1 à 5 pour un camp ; chaîne vide au-delà. */
export function nextPlayerLabel(document: BoardDocument, side: Side): string {
  const used = new Set(
    document.elements
      .filter((element) => element.type === 'player' && element.side === side)
      .map((element) => (element.type === 'player' ? element.label : '')),
  );
  for (let number = 1; number <= 5; number += 1) {
    if (!used.has(String(number))) return String(number);
  }
  return '';
}

/** Simplifie un tracé à main levée : supprime les points trop proches. */
export function simplifyPoints(points: readonly number[], minDistance = 4): number[] {
  const result: number[] = [];
  for (let index = 0; index + 1 < points.length; index += 2) {
    const x = clampCoordinate(points[index] ?? 0);
    const y = clampCoordinate(points[index + 1] ?? 0);
    const lastX = result.at(-2);
    const lastY = result.at(-1);
    const isLast = index + 2 >= points.length - 1;
    if (
      lastX === undefined ||
      lastY === undefined ||
      Math.hypot(x - lastX, y - lastY) >= minDistance ||
      isLast
    ) {
      result.push(x, y);
    }
  }
  const max = DOCUMENT_LIMITS.pathPoints * 2;
  if (result.length <= max) return result;
  const step = Math.ceil(result.length / 2 / DOCUMENT_LIMITS.pathPoints);
  const reduced: number[] = [];
  for (let index = 0; index < result.length; index += step * 2) {
    reduced.push(result[index] ?? 0, result[index + 1] ?? 0);
  }
  return reduced.slice(0, max);
}
