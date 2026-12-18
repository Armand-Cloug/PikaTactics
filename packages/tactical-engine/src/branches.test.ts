import { describe, expect, it } from 'vitest';
import {
  addBranch,
  addElement,
  addElementAtPhase,
  addPhase,
  boardDocumentSchema,
  createDefaultDocument,
  getTrack,
  interpolateScene,
  isBranchOrigin,
  movePhase,
  removeBranch,
  removeElements,
  removePhase,
  renameBranch,
  resolveScene,
  setLevelAtPhase,
  translateAtPhase,
  updatePhase,
  type BoardDocument,
  type BoardElement,
} from './index';

const names = { players: 'Joueurs', utility: 'Utilitaires', notes: 'Annotations', phase: 'Setup' };

/** Ligne principale Setup → Exec A, variante « Rotation B » partant de Setup. */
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
    rotation: null,
  };
  document = addElement(document, player);
  document = addPhase(document, 0, 'Exec A').document;
  const setupId = document.phases[0]?.id ?? '';
  const branch = addBranch(document, setupId, 'Rotation B', 'Rotate');
  return { document: branch.document, branchId: branch.branchId ?? '', setupId, layerId };
}

const at = (document: BoardDocument, phase: number, branch: string | null, id = 'p1') =>
  resolveScene(document, phase, branch).find((element) => element.id === id);

describe('variantes', () => {
  it('piste : phases communes puis phases propres, document valide', () => {
    const { document, branchId } = setup();
    const track = getTrack(document, branchId);
    expect(track.phases.map((phase) => phase.name)).toEqual(['Setup', 'Rotate']);
    expect(track.shared).toBe(1);
    expect(getTrack(document, 'inconnue').phases.map((phase) => phase.name)).toEqual([
      'Setup',
      'Exec A',
    ]);
    expect(boardDocumentSchema.safeParse(document).success).toBe(true);
  });

  it('déplacements indépendants entre ligne principale et variante', () => {
    const initial = setup();
    const { branchId } = initial;
    let { document } = initial;
    document = translateAtPhase(document, 1, ['p1'], 300, 0);
    document = translateAtPhase(document, 1, ['p1'], 0, 400, branchId);
    expect(at(document, 1, null)).toMatchObject({ x: 400, y: 100 });
    expect(at(document, 1, branchId)).toMatchObject({ x: 100, y: 500 });
    // Phase commune modifiée depuis la variante : la ligne principale suit.
    document = translateAtPhase(document, 0, ['p1'], 10, 0, branchId);
    expect(at(document, 0, null)).toMatchObject({ x: 110 });
    const moved = interpolateScene(document, 1, 0.5, branchId).find((item) => item.id === 'p1');
    expect(moved).toMatchObject({ x: 105, y: 300 });
    expect(boardDocumentSchema.safeParse(document).success).toBe(true);
  });

  it('ajout de phases : après une phase commune → ligne principale, sinon → variante', () => {
    const initial = setup();
    const { branchId } = initial;
    let { document } = initial;
    document = addPhase(document, 0, 'Rotate 2', branchId).document;
    expect(getTrack(document, branchId).phases.map((phase) => phase.name)).toEqual([
      'Setup',
      'Rotate 2',
      'Rotate',
    ]);
    expect(document.phases).toHaveLength(2);
    const fromBranch = addPhase(document, 2, 'Fin', branchId);
    expect(fromBranch.index).toBe(3);
    expect(fromBranch.document.branches[0]?.phases).toHaveLength(3);
  });

  it('élément posé dans une variante : absent de la ligne principale', () => {
    const { document, branchId, layerId } = setup();
    const smoke: BoardElement = {
      id: 's1',
      layerId,
      type: 'grenade',
      kind: 'smoke',
      x: 500,
      y: 500,
      from: null,
    };
    const next = addElementAtPhase(document, 1, smoke, branchId);
    expect(at(next, 1, branchId, 's1')?.hidden).toBe(false);
    expect(at(next, 0, branchId, 's1')?.hidden).toBe(true);
    expect(at(next, 1, null, 's1')?.hidden).toBe(true);
    expect(boardDocumentSchema.safeParse(next).success).toBe(true);
  });

  it('phase de départ protégée ; suppression, renommage, nettoyage des images clés', () => {
    const initial = setup();
    const { branchId, setupId } = initial;
    let { document } = initial;
    expect(isBranchOrigin(document, setupId)).toBe(true);
    expect(removePhase(document, setupId)).toBe(document);
    const branchPhase = document.branches[0]?.phases[0]?.id ?? '';
    expect(removePhase(document, branchPhase)).toBe(document);
    expect(
      updatePhase(document, branchPhase, { notes: 'Si push court' }).branches[0]?.phases[0]?.notes,
    ).toBe('Si push court');
    expect(movePhase(document, branchPhase, 'left')).toBe(document);
    document = renameBranch(document, branchId, 'Retake');
    expect(document.branches[0]?.name).toBe('Retake');
    document = translateAtPhase(document, 1, ['p1'], 5, 5, branchId);
    const pruned = removeElements(document, ['p1']);
    expect(pruned.branches[0]?.phases[0]?.keyframes).toEqual({});
    expect(removeBranch(document, branchId).branches).toEqual([]);
  });

  it('refus : départ inconnu, images clés invalides dans une variante, limite', () => {
    const { document } = setup();
    const bad = { ...document, branches: [{ ...document.branches[0], fromPhaseId: 'ghost' }] };
    expect(boardDocumentSchema.safeParse(bad).success).toBe(false);
    const branch = document.branches[0];
    const orphan = {
      ...document,
      branches: [
        { ...branch, phases: [{ ...branch?.phases[0], keyframes: { ghost: { hidden: true } } }] },
      ],
    };
    expect(boardDocumentSchema.safeParse(orphan).success).toBe(false);
    let full = document;
    for (let index = 0; index < 10; index += 1) {
      full = addBranch(full, full.phases[0]?.id ?? '', `V${index}`, 'P').document;
    }
    expect(full.branches).toHaveLength(8);
  });
});

describe('étages', () => {
  it('étage de base en phase 1, image clé ensuite, fondu entre étages', () => {
    let { document } = setup();
    document = setLevelAtPhase(document, 1, ['p1'], 'lower');
    expect(at(document, 0, null)?.level).toBe('main');
    expect(at(document, 1, null)?.level).toBe('lower');
    expect(document.phases[1]?.keyframes.p1).toEqual({ level: 'lower' });
    const early = interpolateScene(document, 1, 0.2).find((item) => item.id === 'p1');
    const late = interpolateScene(document, 1, 0.9).find((item) => item.id === 'p1');
    expect(early?.level).toBe('main');
    expect(late?.level).toBe('lower');
    document = setLevelAtPhase(document, 0, ['p1'], 'lower');
    expect(document.elements[0]?.level).toBe('lower');
    expect(setLevelAtPhase(document, 0, ['p1'], 'lower')).toBe(document);
    expect(boardDocumentSchema.safeParse(document).success).toBe(true);
    const invalid = { ...document, elements: [{ ...document.elements[0], level: 'roof' }] };
    expect(boardDocumentSchema.safeParse(invalid).success).toBe(false);
  });
});
