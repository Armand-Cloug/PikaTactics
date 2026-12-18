import { isEditableLayer } from './commands';
import type { BoardDocument, BoardElement } from './document';
import { moveAtPhase, resolveScene } from './timeline';

/**
 * Alignement, distribution et sélection au lasso. Chaque élément est
 * représenté par un point de référence : sa position, ou le centre de
 * l'emprise de ses points pour un tracé. Les déplacements passent par
 * `moveAtPhase` (images clés à partir de la phase 2, comme à la souris).
 */

export const ALIGN_MODES = ['left', 'center-x', 'right', 'top', 'center-y', 'bottom'] as const;
export type AlignMode = (typeof ALIGN_MODES)[number];

export function anchorOf(element: BoardElement): { x: number; y: number } {
  if (element.type !== 'path') return { x: element.x, y: element.y };
  const xs = element.points.filter((_, index) => index % 2 === 0);
  const ys = element.points.filter((_, index) => index % 2 === 1);
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
}

function targets(
  document: BoardDocument,
  phaseIndex: number,
  ids: readonly string[],
  branchId: string | null,
) {
  const wanted = new Set(ids);
  return resolveScene(document, phaseIndex, branchId)
    .filter((element) => wanted.has(element.id) && isEditableLayer(document, element.layerId))
    .map((element) => ({ id: element.id, ...anchorOf(element) }));
}

/** Aligne les éléments (au moins deux) sur le bord ou le centre de leur ensemble. */
export function alignElements(
  document: BoardDocument,
  phaseIndex: number,
  ids: readonly string[],
  mode: AlignMode,
  branchId: string | null = null,
): BoardDocument {
  const items = targets(document, phaseIndex, ids, branchId);
  if (items.length < 2) return document;
  const horizontal = mode === 'left' || mode === 'center-x' || mode === 'right';
  const values = items.map((item) => (horizontal ? item.x : item.y));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const target =
    mode === 'left' || mode === 'top'
      ? min
      : mode === 'right' || mode === 'bottom'
        ? max
        : (min + max) / 2;
  const moves = new Map(
    items.map((item) => {
      const delta = Math.round((target - (horizontal ? item.x : item.y)) * 10) / 10;
      return [item.id, horizontal ? { dx: delta, dy: 0 } : { dx: 0, dy: delta }] as const;
    }),
  );
  return moveAtPhase(document, phaseIndex, moves, branchId);
}

/**
 * Répartit les éléments (au moins trois) à intervalles égaux entre les deux
 * extrêmes, sur un axe.
 */
export function distributeElements(
  document: BoardDocument,
  phaseIndex: number,
  ids: readonly string[],
  axis: 'x' | 'y',
  branchId: string | null = null,
): BoardDocument {
  const items = targets(document, phaseIndex, ids, branchId).sort((a, b) => a[axis] - b[axis]);
  if (items.length < 3) return document;
  const first = items[0]?.[axis] ?? 0;
  const last = items[items.length - 1]?.[axis] ?? 0;
  const step = (last - first) / (items.length - 1);
  const moves = new Map(
    items.map((item, index) => {
      const delta = Math.round((first + step * index - item[axis]) * 10) / 10;
      return [item.id, axis === 'x' ? { dx: delta, dy: 0 } : { dx: 0, dy: delta }] as const;
    }),
  );
  return moveAtPhase(document, phaseIndex, moves, branchId);
}

/** Point dans un polygone (x0, y0, x1, y1…), règle pair-impair. */
export function pointInPolygon(x: number, y: number, polygon: readonly number[]): boolean {
  const count = Math.floor(polygon.length / 2);
  if (count < 3) return false;
  let inside = false;
  for (let i = 0, j = count - 1; i < count; j = i, i += 1) {
    const xi = polygon[i * 2] ?? 0;
    const yi = polygon[i * 2 + 1] ?? 0;
    const xj = polygon[j * 2] ?? 0;
    const yj = polygon[j * 2 + 1] ?? 0;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Identifiants des éléments dont le point de référence est dans le lasso. */
export function elementsInLasso(
  elements: readonly BoardElement[],
  polygon: readonly number[],
): string[] {
  return elements
    .filter((element) => {
      const { x, y } = anchorOf(element);
      return pointInPolygon(x, y, polygon);
    })
    .map((element) => element.id);
}
