import { describe, expect, it } from 'vitest';
import {
  BOARD_SIZE,
  DOCUMENT_LIMITS,
  addElement,
  addLayer,
  boardDocumentSchema,
  canRedo,
  canUndo,
  commit,
  createDefaultDocument,
  createHistory,
  duplicateElements,
  moveLayer,
  nextPlayerLabel,
  redo,
  removeElements,
  removeLayer,
  reorderElement,
  simplifyPoints,
  translateElements,
  undo,
  updateElement,
  updateLayer,
  linkedLineupIds,
  type BoardDocument,
  type BoardElement,
} from './index';

const names = { players: 'Joueurs', utility: 'Utilitaires', notes: 'Annotations' };

function setup() {
  const document = createDefaultDocument(names);
  const layerId = document.layers[2]?.id ?? '';
  return { document, layerId };
}

function player(layerId: string, id = 'p1', side: 'T' | 'CT' = 'CT', label = '1'): BoardElement {
  return { id, layerId, type: 'player', side, label, x: 100, y: 100, rotation: null };
}

describe('document', () => {
  it('document par défaut valide, trois calques', () => {
    const { document } = setup();
    expect(boardDocumentSchema.parse(document).layers.map((layer) => layer.name)).toEqual([
      'Annotations',
      'Utilitaires',
      'Joueurs',
    ]);
  });

  it('refuse coordonnées hors repère, ids dupliqués, calque inconnu, champ inconnu', () => {
    const { document, layerId } = setup();
    const base = addElement(document, player(layerId));
    expect(boardDocumentSchema.safeParse(base).success).toBe(true);

    const outside = { ...base, elements: [{ ...player(layerId), x: BOARD_SIZE + 1 }] };
    expect(boardDocumentSchema.safeParse(outside).success).toBe(false);

    const duplicate = { ...base, elements: [player(layerId), player(layerId)] };
    expect(boardDocumentSchema.safeParse(duplicate).success).toBe(false);

    const orphan = { ...base, elements: [player('nope')] };
    expect(boardDocumentSchema.safeParse(orphan).success).toBe(false);

    const extra = { ...base, elements: [{ ...player(layerId), script: 'x' }] };
    expect(boardDocumentSchema.safeParse(extra).success).toBe(false);
  });

  it('refuse un texte avec caractères de contrôle et un tracé impair', () => {
    const { document, layerId } = setup();
    const text = {
      ...document,
      elements: [
        { id: 't', layerId, type: 'text', x: 1, y: 1, text: 'a\u0007', color: 'amber', size: 16 },
      ],
    };
    expect(boardDocumentSchema.safeParse(text).success).toBe(false);
    const path = {
      ...document,
      elements: [
        {
          id: 'l',
          layerId,
          type: 'path',
          points: [1, 2, 3],
          color: 'amber',
          width: 3,
          dashed: false,
          arrow: false,
        },
      ],
    };
    expect(boardDocumentSchema.safeParse(path).success).toBe(false);
  });

  it('limite le nombre d’éléments', () => {
    const { document, layerId } = setup();
    const full: BoardDocument = {
      ...document,
      elements: Array.from({ length: DOCUMENT_LIMITS.elements }, (_, index) =>
        player(layerId, `p${index}`),
      ),
    };
    expect(addElement(full, player(layerId, 'extra'))).toBe(full);
    expect(
      boardDocumentSchema.safeParse({ ...full, elements: [...full.elements, player(layerId, 'x')] })
        .success,
    ).toBe(false);
  });
});

describe('commandes', () => {
  it('ajout refusé sur calque verrouillé ou masqué', () => {
    const { document, layerId } = setup();
    const locked = updateLayer(document, layerId, { locked: true });
    expect(addElement(locked, player(layerId))).toBe(locked);
    const hidden = updateLayer(document, layerId, { visible: false });
    expect(addElement(hidden, player(layerId))).toBe(hidden);
  });

  it('mise à jour : nouvel objet seulement si changement', () => {
    const { document, layerId } = setup();
    const doc = addElement(document, player(layerId));
    expect(updateElement(doc, 'p1', { label: '1' })).toBe(doc);
    const next = updateElement(doc, 'p1', { label: '2' });
    expect(next).not.toBe(doc);
    expect(next.elements[0]).toMatchObject({ label: '2' });
    expect(doc.elements[0]).toMatchObject({ label: '1' });
  });

  it('grenades liées à une lineup (v0.5)', () => {
    const { document, layerId } = setup();
    const lineupId = 'abcdefghijklmnopqrstuv';
    const grenade = (id: string, link?: string): BoardElement => ({
      id,
      layerId,
      type: 'grenade',
      kind: 'smoke',
      x: 10,
      y: 10,
      from: { x: 20, y: 20 },
      ...(link ? { lineupId: link } : {}),
    });
    let doc = addElement(document, grenade('g1', lineupId));
    doc = addElement(doc, grenade('g2', lineupId));
    doc = addElement(doc, grenade('g3'));
    expect(boardDocumentSchema.safeParse(doc).success).toBe(true);
    expect(linkedLineupIds(doc)).toEqual([lineupId]);
    const invalid = addElement(document, grenade('g4', '../etc/passwd'));
    expect(boardDocumentSchema.safeParse(invalid).success).toBe(false);
  });

  it('déplacement borné au repère, tracés et grenades compris', () => {
    const { document, layerId } = setup();
    let doc = addElement(document, player(layerId));
    doc = addElement(doc, {
      id: 'g',
      layerId,
      type: 'grenade',
      kind: 'smoke',
      x: 10,
      y: 10,
      from: { x: 20, y: 20 },
    });
    doc = addElement(doc, {
      id: 'l',
      layerId,
      type: 'path',
      points: [0, 0, 50, 50],
      color: 'amber',
      width: 3,
      dashed: false,
      arrow: true,
    });
    const moved = translateElements(doc, ['p1', 'g', 'l'], -500, 30);
    expect(moved.elements).toMatchObject([
      { x: 0, y: 130 },
      { x: 0, y: 40, from: { x: 0, y: 50 } },
      { points: [0, 30, 0, 80] },
    ]);
    expect(boardDocumentSchema.safeParse(moved).success).toBe(true);
    const locked = updateLayer(doc, layerId, { locked: true });
    expect(translateElements(locked, ['p1'], 5, 5)).toBe(locked);
  });

  it('suppression, duplication, ordre', () => {
    const { document, layerId } = setup();
    let doc = addElement(document, player(layerId, 'a'));
    doc = addElement(doc, player(layerId, 'b', 'CT', '2'));
    const { document: duplicated, ids } = duplicateElements(doc, ['a']);
    expect(ids).toHaveLength(1);
    expect(duplicated.elements.at(-1)).toMatchObject({ x: 124, y: 124 });
    expect(reorderElement(doc, 'a', 'front').elements.map((element) => element.id)).toEqual([
      'b',
      'a',
    ]);
    expect(reorderElement(doc, 'a', 'back')).toBe(doc);
    expect(removeElements(doc, ['a']).elements.map((element) => element.id)).toEqual(['b']);
    expect(removeElements(doc, ['zzz'])).toBe(doc);
  });

  it('calques : ajout, ordre, suppression avec ses éléments, dernier conservé', () => {
    const { document, layerId } = setup();
    const doc = addElement(document, player(layerId));
    const withLayer = addLayer(doc, 'Variante');
    expect(withLayer.layers).toHaveLength(4);
    const top = withLayer.layers.at(-1)?.id ?? '';
    expect(moveLayer(withLayer, top, 'up')).toBe(withLayer);
    expect(moveLayer(withLayer, top, 'down').layers.at(-2)?.id).toBe(top);
    const removed = removeLayer(doc, layerId);
    expect(removed.elements).toHaveLength(0);
    const single = { ...doc, layers: doc.layers.slice(2) };
    expect(removeLayer(single, layerId)).toBe(single);
  });

  it('numérotation des joueurs par camp', () => {
    const { document, layerId } = setup();
    let doc = addElement(document, player(layerId, 'a', 'CT', '1'));
    doc = addElement(doc, player(layerId, 'b', 'CT', '3'));
    expect(nextPlayerLabel(doc, 'CT')).toBe('2');
    expect(nextPlayerLabel(doc, 'T')).toBe('1');
  });

  it('simplification des tracés', () => {
    expect(simplifyPoints([0, 0, 1, 1, 2, 2, 50, 50])).toEqual([0, 0, 50, 50]);
    const long = Array.from({ length: 2000 }, (_, index) => index % 1000);
    expect(simplifyPoints(long, 0).length).toBeLessThanOrEqual(DOCUMENT_LIMITS.pathPoints * 2);
  });
});

describe('historique', () => {
  it('annuler / rétablir, branche effacée, limite', () => {
    const { document, layerId } = setup();
    let history = createHistory(document);
    expect(canUndo(history)).toBe(false);
    history = commit(history, addElement(history.present, player(layerId, 'a')));
    history = commit(history, addElement(history.present, player(layerId, 'b', 'CT', '2')));
    expect(commit(history, history.present)).toBe(history);
    history = undo(history);
    expect(history.present.elements).toHaveLength(1);
    expect(canRedo(history)).toBe(true);
    history = redo(history);
    expect(history.present.elements).toHaveLength(2);
    history = undo(undo(history));
    history = commit(history, addElement(history.present, player(layerId, 'c')));
    expect(canRedo(history)).toBe(false);
    let limited = createHistory(document);
    for (let index = 0; index < 5; index += 1) {
      limited = commit(limited, addElement(limited.present, player(layerId, `x${index}`)), 3);
    }
    expect(limited.past).toHaveLength(3);
  });
});
