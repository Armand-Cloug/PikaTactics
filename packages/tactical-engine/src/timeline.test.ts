import { describe, expect, it } from 'vitest';
import {
  MIGRATED_PHASE,
  addElement,
  addElementAtPhase,
  addPhase,
  boardDocumentSchema,
  clearKeyframes,
  createDefaultDocument,
  duplicateElements,
  easeInOut,
  interpolateScene,
  movePhase,
  playbackDuration,
  removeElements,
  removePhase,
  resolveScene,
  setHiddenAtPhase,
  setRotationAtPhase,
  translateAtPhase,
  updatePhase,
  type BoardDocument,
  type BoardElement,
} from './index';

const names = { players: 'Joueurs', utility: 'Utilitaires', notes: 'Annotations', phase: 'Setup' };

/** Document avec un joueur (p1) et un tracé (path1), puis deux phases ajoutées. */
function setup() {
  let document = createDefaultDocument(names);
  const layerId = document.layers[2]?.id ?? '';
  const player: BoardElement = {
    id: 'p1',
    layerId,
    type: 'player',
    side: 'T',
    label: '1',
    x: 100,
    y: 100,
    rotation: 0,
  };
  const path: BoardElement = {
    id: 'path1',
    layerId,
    type: 'path',
    points: [10, 10, 50, 50],
    color: 'amber',
    width: 4,
    dashed: false,
    arrow: true,
  };
  document = addElement(addElement(document, player), path);
  document = addPhase(document, 0, 'Exec').document;
  document = addPhase(document, 1, 'Post-plant').document;
  return document;
}

const at = (document: BoardDocument, phase: number, id = 'p1') =>
  resolveScene(document, phase).find((element) => element.id === id);

describe('schéma v2 et conversion', () => {
  it('nouveau document : une phase nommée, valide', () => {
    const document = createDefaultDocument(names);
    expect(document.schemaVersion).toBe(2);
    expect(document.phases.map((phase) => phase.name)).toEqual(['Setup']);
    expect(boardDocumentSchema.safeParse(document).success).toBe(true);
  });

  it('document v1 converti en une phase unique, éléments conservés', () => {
    const { phases: _phases, ...v2 } = setup();
    const v1 = { ...v2, schemaVersion: 1 };
    const parsed = boardDocumentSchema.parse(v1);
    expect(parsed.schemaVersion).toBe(2);
    expect(parsed.phases).toEqual([
      { ...MIGRATED_PHASE, duration: 2000, notes: '', keyframes: {} },
    ]);
    expect(parsed.elements).toEqual(v2.elements);
  });

  it('refuse image clé orpheline, propriété non animable, doublon d’identifiant', () => {
    const document = setup();
    const withKeyframe = (keyframes: object) => ({
      ...document,
      phases: document.phases.map((phase, index) =>
        index === 1 ? { ...phase, keyframes } : phase,
      ),
    });
    expect(boardDocumentSchema.safeParse(withKeyframe({ ghost: { hidden: true } })).success).toBe(
      false,
    );
    expect(boardDocumentSchema.safeParse(withKeyframe({ path1: { x: 5 } })).success).toBe(false);
    expect(boardDocumentSchema.safeParse(withKeyframe({ path1: { hidden: true } })).success).toBe(
      true,
    );
    expect(
      boardDocumentSchema.safeParse(withKeyframe({ p1: { x: 5, rotation: 90 } })).success,
    ).toBe(true);
    expect(boardDocumentSchema.safeParse(withKeyframe({ p1: { z: 1 } })).success).toBe(false);
    const duplicate = {
      ...document,
      phases: [...document.phases, { ...document.phases[0], id: 'p1' }],
    };
    expect(boardDocumentSchema.safeParse(duplicate).success).toBe(false);
  });

  it('notes : plusieurs lignes acceptées, caractères de contrôle refusés', () => {
    const document = setup();
    const notes = (value: string) =>
      boardDocumentSchema.safeParse(
        updatePhase(document, document.phases[0]?.id ?? '', { notes: value }),
      );
    expect(notes('Smoke CT\r\nFlash A').success).toBe(true);
    expect(notes('bip\u0007').success).toBe(false);
  });
});

describe('états par phase', () => {
  it('déplacement en phase 1 : image clé, phase 0 inchangée, phase 2 hérite', () => {
    const document = translateAtPhase(setup(), 1, ['p1'], 50, 20);
    expect(at(document, 0)).toMatchObject({ x: 100, y: 100 });
    expect(at(document, 1)).toMatchObject({ x: 150, y: 120 });
    expect(at(document, 2)).toMatchObject({ x: 150, y: 120 });
    expect(document.phases[1]?.keyframes).toEqual({ p1: { x: 150, y: 120 } });
    expect(boardDocumentSchema.safeParse(document).success).toBe(true);
  });

  it('déplacement en phase 0 : état de base ; tracé : toujours l’état de base', () => {
    let document = translateAtPhase(setup(), 1, ['p1'], 50, 0);
    document = translateAtPhase(document, 0, ['p1'], 10, 0);
    expect(at(document, 0)).toMatchObject({ x: 110 });
    expect(at(document, 1)).toMatchObject({ x: 150 });
    document = translateAtPhase(document, 2, ['path1'], 5, 5);
    expect(at(document, 0, 'path1')).toMatchObject({ points: [15, 15, 55, 55] });
    expect(document.phases[2]?.keyframes.path1).toBeUndefined();
  });

  it('orientation par phase et visibilité héritée', () => {
    let document = setRotationAtPhase(setup(), 2, 'p1', 270);
    expect(at(document, 1)).toMatchObject({ rotation: 0 });
    expect(at(document, 2)).toMatchObject({ rotation: 270 });
    document = setHiddenAtPhase(document, 1, ['path1'], true);
    expect(at(document, 0, 'path1')?.hidden).toBe(false);
    expect(at(document, 2, 'path1')?.hidden).toBe(true);
    // Valeur identique à l'héritage : rien n'est enregistré.
    expect(setHiddenAtPhase(document, 2, ['path1'], true)).toBe(document);
    document = setHiddenAtPhase(document, 2, ['path1'], false);
    expect(at(document, 2, 'path1')?.hidden).toBe(false);
    expect(clearKeyframes(document, 2, ['path1']).phases[2]?.keyframes.path1).toBeUndefined();
  });
});

describe('ajout depuis une phase', () => {
  it('élément posé en phase 2 : masqué avant, visible ensuite', () => {
    const base = setup();
    const layerId = base.layers[2]?.id ?? '';
    const smoke: BoardElement = {
      id: 's1',
      layerId,
      type: 'grenade',
      kind: 'smoke',
      x: 300,
      y: 300,
      from: null,
    };
    const document = addElementAtPhase(base, 2, smoke);
    expect([0, 1, 2].map((phase) => at(document, phase, 's1')?.hidden)).toEqual([
      true,
      true,
      false,
    ]);
    expect(addElementAtPhase(base, 0, smoke).phases.every((phase) => !phase.keyframes.s1)).toBe(
      true,
    );
    expect(boardDocumentSchema.safeParse(document).success).toBe(true);
  });
});

describe('animation', () => {
  it('interpolation des positions, de l’orientation (plus court chemin) et de l’opacité', () => {
    let document = translateAtPhase(setup(), 1, ['p1'], 100, 0);
    document = setRotationAtPhase(document, 1, 'p1', 350);
    document = setHiddenAtPhase(document, 1, ['path1'], true);
    const start = interpolateScene(document, 1, 0);
    const middle = interpolateScene(document, 1, 0.5);
    const end = interpolateScene(document, 1, 1);
    expect(start.find((element) => element.id === 'p1')).toMatchObject({ x: 100, rotation: 0 });
    expect(middle.find((element) => element.id === 'p1')).toMatchObject({ x: 150, rotation: 355 });
    expect(end.find((element) => element.id === 'p1')).toMatchObject({ x: 200, rotation: 350 });
    expect(middle.find((element) => element.id === 'path1')).toMatchObject({
      hidden: false,
      opacity: 0.5,
    });
    expect(interpolateScene(document, 0, 0.5)).toEqual(resolveScene(document, 0));
  });

  it('courbe d’accélération bornée et durée de lecture', () => {
    expect([easeInOut(-1), easeInOut(0.5), easeInOut(2)]).toEqual([0, 0.5, 1]);
    let document = setup();
    document = updatePhase(document, document.phases[1]?.id ?? '', { duration: 1500 });
    expect(playbackDuration(document)).toBe(1500 + 2000);
    expect(playbackDuration(document, 1)).toBe(2000);
  });
});

describe('gestion des phases', () => {
  it('suppression : images clés reportées, états suivants inchangés', () => {
    let document = translateAtPhase(setup(), 1, ['p1'], 50, 0);
    document = setRotationAtPhase(document, 2, 'p1', 90);
    const removed = removePhase(document, document.phases[1]?.id ?? '');
    expect(removed.phases.map((phase) => phase.name)).toEqual(['Setup', 'Post-plant']);
    expect(at(removed, 1)).toMatchObject({ x: 150, rotation: 90 });
    const single = removePhase(
      removePhase(removed, removed.phases[1]?.id ?? ''),
      removed.phases[0]?.id ?? '',
    );
    expect(single.phases).toHaveLength(1);
  });

  it('réordonner, renommer, limites', () => {
    const document = setup();
    const moved = movePhase(document, document.phases[2]?.id ?? '', 'left');
    expect(moved.phases.map((phase) => phase.name)).toEqual(['Setup', 'Post-plant', 'Exec']);
    expect(movePhase(document, document.phases[0]?.id ?? '', 'left')).toBe(document);
    const renamed = updatePhase(document, document.phases[0]?.id ?? '', { name: 'Default' });
    expect(renamed.phases[0]?.name).toBe('Default');
    expect(updatePhase(renamed, renamed.phases[0]?.id ?? '', { name: 'Default' })).toBe(renamed);
    let full = document;
    for (let index = 0; index < 30; index += 1) full = addPhase(full, 0, `P${index}`).document;
    expect(full.phases).toHaveLength(24);
  });

  it('suppression et duplication d’éléments : images clés nettoyées ou copiées', () => {
    let document = translateAtPhase(setup(), 1, ['p1'], 50, 0);
    const duplicated = duplicateElements(document, ['p1'], 24);
    const copy = duplicated.ids[0] ?? '';
    expect(duplicated.document.phases[1]?.keyframes[copy]).toEqual({ x: 174, y: 124 });
    document = removeElements(duplicated.document, ['p1']);
    expect(document.phases[1]?.keyframes.p1).toBeUndefined();
    expect(boardDocumentSchema.safeParse(document).success).toBe(true);
  });
});
