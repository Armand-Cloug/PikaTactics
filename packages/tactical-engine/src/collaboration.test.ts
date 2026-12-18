import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addBranch,
  addElement,
  addPhase,
  createDefaultDocument,
  getTrack,
  removeElements,
  reorderElement,
  repairDocument,
  translateAtPhase,
  updateElement,
  type BoardDocument,
  type BoardElement,
} from './index';
import {
  boardRoot,
  encodeBoardDocument,
  isBoardEmpty,
  readBoardDocument,
  writeBoardDocument,
} from './yjs';

const names = { players: 'Joueurs', utility: 'Utilitaires', notes: 'Annotations' };

/** Élément d'un tableau, présent par construction du test. */
function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`index ${index} absent`);
  return item;
}

function base(): BoardDocument {
  let document = createDefaultDocument(names);
  const layer = at(document.layers, 2).id;
  for (const [id, x] of [
    ['p1', 100],
    ['p2', 200],
    ['p3', 300],
  ] as const) {
    const player: BoardElement = {
      id,
      layerId: layer,
      type: 'player',
      side: 'T',
      label: id.slice(1),
      x,
      y: 500,
      rotation: null,
    };
    document = addElement(document, player);
  }
  document = addPhase(document, 0, 'Exec').document;
  // Variante depuis la première phase, avec une image clé propre.
  const branch = addBranch(document, at(document.phases, 0).id, 'Fake B', 'Rotate');
  const branchId = branch.branchId ?? '';
  const index = getTrack(branch.document, branchId).phases.length - 1;
  return translateAtPhase(branch.document, index, ['p1'], 40, 0, branchId);
}

/** Deux répliques synchronisées à partir du même état initial. */
function replicas(document: BoardDocument) {
  const a = new Y.Doc();
  writeBoardDocument(a, document);
  const b = new Y.Doc();
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  return { a, b };
}

/** Échange des mises à jour (modifications faites hors ligne de part et d'autre). */
function merge(a: Y.Doc, b: Y.Doc) {
  const fromA = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
  const fromB = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
  Y.applyUpdate(b, fromA);
  Y.applyUpdate(a, fromB);
}

describe('représentation Yjs du document', () => {
  it('aller-retour fidèle, état vide reconnu', () => {
    const document = base();
    const doc = new Y.Doc();
    expect(isBoardEmpty(doc)).toBe(true);
    writeBoardDocument(doc, document);
    expect(isBoardEmpty(doc)).toBe(false);
    // Variante et image clé de variante comprises.
    expect(document.branches).toHaveLength(1);
    expect(Object.keys(at(at(document.branches, 0).phases, 0).keyframes)).toEqual(['p1']);
    expect(readBoardDocument(doc)).toEqual(document);
    expect(repairDocument(document)).toEqual(document);
    const restored = new Y.Doc();
    Y.applyUpdate(restored, encodeBoardDocument(document));
    expect(readBoardDocument(restored)).toEqual(document);
  });

  it("n'émet que les différences (un champ modifié = une petite mise à jour)", () => {
    const document = base();
    const doc = new Y.Doc();
    writeBoardDocument(doc, document);
    const updates: Uint8Array[] = [];
    doc.on('update', (update: Uint8Array) => updates.push(update));
    writeBoardDocument(doc, document);
    expect(updates).toHaveLength(0);
    writeBoardDocument(doc, updateElement(document, 'p2', { x: 250 }));
    expect(updates).toHaveLength(1);
    expect(at(updates, 0).byteLength).toBeLessThan(80);
    expect(readBoardDocument(doc).elements[1]).toMatchObject({ id: 'p2', x: 250 });
  });

  it('ordre : déplacer un élément conserve les autres objets Yjs', () => {
    const document = base();
    const doc = new Y.Doc();
    writeBoardDocument(doc, document);
    const elements = boardRoot(doc).get('elements') as Y.Array<Y.Map<unknown>>;
    const second = elements.get(1);
    const front = reorderElement(document, 'p1', 'front');
    writeBoardDocument(doc, front);
    expect(readBoardDocument(doc).elements.map((element) => element.id)).toEqual([
      'p2',
      'p3',
      'p1',
    ]);
    // p2 n'a pas été recréé (identité Yjs conservée).
    expect(elements.get(0)).toBe(second);
  });

  it('fusion : modifications concurrentes de deux éléments différents conservées', () => {
    const document = base();
    const { a, b } = replicas(document);
    writeBoardDocument(a, translateAtPhase(document, 1, ['p1'], 40, 0));
    writeBoardDocument(b, updateElement(document, 'p3', { label: '9' }));
    merge(a, b);
    const left = readBoardDocument(a);
    expect(left).toEqual(readBoardDocument(b));
    expect(at(left.phases, 1).keyframes.p1).toEqual({ x: 140, y: 500 });
    expect(left.elements.find((element) => element.id === 'p3')).toMatchObject({ label: '9' });
  });

  it('fusion : suppression concurrente d’un élément déplacé → document valide', () => {
    const document = base();
    const { a, b } = replicas(document);
    writeBoardDocument(a, removeElements(document, ['p2']));
    writeBoardDocument(b, translateAtPhase(document, 1, ['p2'], 0, 60));
    merge(a, b);
    const result = readBoardDocument(a);
    expect(result).toEqual(readBoardDocument(b));
    expect(result.elements.map((element) => element.id)).toEqual(['p1', 'p3']);
    // L'image clé orpheline (élément supprimé) est écartée à la lecture.
    expect(at(result.phases, 1).keyframes.p2).toBeUndefined();
  });

  it('fusion : déplacements concurrents du même élément → pas de doublon', () => {
    const document = base();
    const { a, b } = replicas(document);
    writeBoardDocument(a, reorderElement(document, 'p2', 'front'));
    writeBoardDocument(b, reorderElement(document, 'p2', 'back'));
    merge(a, b);
    const result = readBoardDocument(a);
    expect(result).toEqual(readBoardDocument(b));
    expect(result.elements.filter((element) => element.id === 'p2')).toHaveLength(1);
    // L'écriture suivante nettoie le doublon dans l'état Yjs lui-même.
    writeBoardDocument(a, result);
    expect((boardRoot(a).get('elements') as Y.Array<unknown>).length).toBe(3);
  });

  it('fusion : insertions concurrentes conservées des deux côtés', () => {
    const document = base();
    const { a, b } = replicas(document);
    const layer = at(document.layers, 0).id;
    const zone = (id: string, x: number): BoardElement => ({
      id,
      layerId: layer,
      type: 'zone',
      x,
      y: 100,
      radius: 30,
      color: 'amber',
    });
    writeBoardDocument(a, addElement(document, zone('za', 100)));
    writeBoardDocument(b, addElement(document, zone('zb', 400)));
    merge(a, b);
    expect(
      readBoardDocument(a)
        .elements.map((element) => element.id)
        .sort(),
    ).toEqual(['p1', 'p2', 'p3', 'za', 'zb']);
  });
});

describe('réparation déterministe', () => {
  it('valeurs invalides retirées, doublons et orphelins écartés, calque réattribué', () => {
    const document = base();
    const raw = structuredClone(document) as unknown as {
      elements: Record<string, unknown>[];
      phases: { keyframes: Record<string, unknown> }[];
      branches: unknown[];
      layers: unknown[];
    };
    raw.elements.push({ ...at(raw.elements, 0), x: 140 });
    raw.elements.push({ id: 'bad', type: 'player', x: 'nope' });
    raw.elements.push({ ...at(raw.elements, 1), id: 'p9', layerId: 'gone' });
    at(raw.phases, 1).keyframes.ghost = { x: 10, y: 10 };
    raw.branches.push({ id: 'b1', name: 'Var', fromPhaseId: 'missing', phases: [] });
    raw.layers.push({ id: 'l-bad', name: '\u0007', visible: true, locked: false });
    const repaired = repairDocument(raw);
    expect(repaired.elements.map((element) => element.id)).toEqual(['p1', 'p2', 'p3', 'p9']);
    expect(repaired.elements[0]).toMatchObject({ x: 100 });
    expect(repaired.elements[3]).toMatchObject({ layerId: at(document.layers, 2).id });
    expect(at(repaired.phases, 1).keyframes.ghost).toBeUndefined();
    // Variante valide conservée, variante sans phase de départ retirée.
    expect(repaired.branches).toEqual(document.branches);
    expect(repaired.layers).toHaveLength(3);
    expect(repairDocument(raw)).toEqual(repaired);
  });

  it('contenu vide ou étranger → document minimal valide', () => {
    const empty = repairDocument({});
    expect(empty.layers).toHaveLength(1);
    expect(empty.phases).toHaveLength(1);
    expect(repairDocument(null)).toEqual(empty);
  });
});
