import { describe, expect, it } from 'vitest';
import {
  addElement,
  addPhase,
  alignElements,
  createDefaultDocument,
  distributeElements,
  elementsInLasso,
  pointInPolygon,
  resolveScene,
  type BoardElement,
} from './index';

function setup() {
  let document = createDefaultDocument({ players: 'J', utility: 'U', notes: 'N' });
  const layerId = document.layers[2]?.id ?? '';
  const players: BoardElement[] = [
    [100, 100],
    [400, 160],
    [250, 300],
  ].map(([x, y], index) => ({
    id: `p${index}`,
    layerId,
    type: 'player',
    side: 'CT',
    label: String(index),
    x: x ?? 0,
    y: y ?? 0,
    rotation: null,
  }));
  for (const player of players) document = addElement(document, player);
  document = addElement(document, {
    id: 'path',
    layerId,
    type: 'path',
    points: [600, 600, 700, 800],
    color: 'amber',
    width: 3,
    dashed: false,
    arrow: false,
  });
  return addPhase(document, 0, 'Exec').document;
}

const positions = (document: ReturnType<typeof setup>, phase: number) =>
  resolveScene(document, phase)
    .filter((element) => element.type === 'player')
    .map((element) => ('x' in element ? [element.x, element.y] : []));

describe('alignement et distribution', () => {
  it('aligne à gauche et au centre vertical, par phase', () => {
    const ids = ['p0', 'p1', 'p2'];
    const left = alignElements(setup(), 1, ids, 'left');
    expect(positions(left, 1)).toEqual([
      [100, 100],
      [100, 160],
      [100, 300],
    ]);
    expect(positions(left, 0)).toEqual(positions(setup(), 0));
    const middle = alignElements(setup(), 0, ids, 'center-y');
    expect(positions(middle, 0).map(([, y]) => y)).toEqual([200, 200, 200]);
  });

  it('tracé : centre de son emprise ; distribution à intervalles égaux', () => {
    const aligned = alignElements(setup(), 0, ['p0', 'path'], 'right');
    const path = aligned.elements.find((element) => element.id === 'path');
    expect(path).toMatchObject({ points: [600, 600, 700, 800] });
    expect(aligned.elements.find((element) => element.id === 'p0')).toMatchObject({ x: 650 });
    const spread = distributeElements(setup(), 0, ['p0', 'p1', 'p2'], 'x');
    expect(positions(spread, 0).map(([x]) => x)).toEqual([100, 400, 250]);
    const spreadY = distributeElements(setup(), 0, ['p0', 'p1', 'p2'], 'y');
    expect(positions(spreadY, 0).map(([, y]) => y)).toEqual([100, 200, 300]);
    expect(distributeElements(setup(), 0, ['p0', 'p1'], 'x').elements).toEqual(
      setup().elements.map((element) => expect.objectContaining({ id: element.id })),
    );
  });
});

describe('lasso', () => {
  it('point dans un polygone et sélection par point de référence', () => {
    const square = [0, 0, 300, 0, 300, 350, 0, 350];
    expect(pointInPolygon(150, 150, square)).toBe(true);
    expect(pointInPolygon(350, 150, square)).toBe(false);
    expect(pointInPolygon(1, 1, [0, 0, 10, 10])).toBe(false);
    expect(elementsInLasso(setup().elements, square)).toEqual(['p0', 'p2']);
    expect(elementsInLasso(setup().elements, [550, 550, 750, 550, 750, 850, 550, 850])).toEqual([
      'path',
    ]);
  });
});
