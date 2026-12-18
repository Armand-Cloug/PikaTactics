import {
  ANIMATED_TYPES,
  DOCUMENT_LIMITS,
  DOCUMENT_SCHEMA_VERSION,
  MIGRATED_PHASE,
  boardDocumentSchema,
  branchSchema,
  elementSchema,
  keyframeSchema,
  layerSchema,
  phaseSchema,
  upgradeDocument,
  type BoardDocument,
  type BoardElement,
  type Branch,
  type Keyframe,
  type Layer,
  type Phase,
} from './document';

/** Calque recréé si aucun calque valide ne subsiste (identifiant stable). */
export const FALLBACK_LAYER: Layer = { id: 'layer-1', name: 'Layer', visible: true, locked: false };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * Rend valide un document issu de la fusion de modifications concurrentes (ou
 * d'un état collaboratif quelconque), de façon **déterministe** : le même
 * état donne toujours le même document, sur chaque client comme sur le
 * serveur. Les éléments invalides sont retirés, les doublons d'identifiant
 * écartés (le premier l'emporte), les images clés orphelines supprimées, un
 * élément dont le calque a disparu rejoint le calque du dessus, une variante
 * dont la phase de départ a disparu est retirée, les limites sont appliquées
 * par troncature.
 *
 * Cas typique : un éditeur supprime un élément pendant qu'un autre le déplace
 * dans une phase ; après fusion, l'image clé de la phase n'a plus d'élément.
 */
export function repairDocument(raw: unknown): BoardDocument {
  const input = upgradeDocument(raw);
  const source = isRecord(input) ? input : {};
  const used = new Set<string>();
  const claim = (id: string) => {
    if (used.has(id)) return false;
    used.add(id);
    return true;
  };

  const layers: Layer[] = [];
  for (const candidate of asArray(source.layers)) {
    const parsed = layerSchema.safeParse(candidate);
    if (parsed.success && layers.length < DOCUMENT_LIMITS.layers && claim(parsed.data.id)) {
      layers.push(parsed.data);
    }
  }
  if (layers.length === 0) {
    layers.push(FALLBACK_LAYER);
    used.add(FALLBACK_LAYER.id);
  }
  const layerIds = new Set(layers.map((layer) => layer.id));
  const topLayer = layers.at(-1)?.id ?? FALLBACK_LAYER.id;

  const elements: BoardElement[] = [];
  for (const candidate of asArray(source.elements)) {
    if (elements.length >= DOCUMENT_LIMITS.elements) break;
    const parsed = elementSchema.safeParse(candidate);
    if (!parsed.success || !claim(parsed.data.id)) continue;
    const element = parsed.data;
    elements.push(layerIds.has(element.layerId) ? element : { ...element, layerId: topLayer });
  }
  const types = new Map(elements.map((element) => [element.id, element.type]));

  const cleanKeyframes = (value: unknown): Record<string, Keyframe> => {
    const result: Record<string, Keyframe> = {};
    if (!isRecord(value)) return result;
    for (const [elementId, keyframe] of Object.entries(value)) {
      const type = types.get(elementId);
      const parsed = keyframeSchema.safeParse(keyframe);
      if (!type || !parsed.success) continue;
      const frame: Keyframe = { ...parsed.data };
      if (!(ANIMATED_TYPES as readonly string[]).includes(type)) {
        delete frame.x;
        delete frame.y;
      }
      if (type !== 'player') delete frame.rotation;
      if (Object.keys(frame).length > 0) result[elementId] = frame;
    }
    return result;
  };

  const cleanPhases = (value: unknown): Phase[] => {
    const phases: Phase[] = [];
    for (const candidate of asArray(value)) {
      if (phases.length >= DOCUMENT_LIMITS.phases) break;
      if (!isRecord(candidate)) continue;
      const parsed = phaseSchema.safeParse({
        ...candidate,
        keyframes: cleanKeyframes(candidate.keyframes),
      });
      if (parsed.success && claim(parsed.data.id)) phases.push(parsed.data);
    }
    return phases;
  };

  const phases = cleanPhases(source.phases);
  if (phases.length === 0) {
    const id = used.has(MIGRATED_PHASE.id) ? `${MIGRATED_PHASE.id}-r` : MIGRATED_PHASE.id;
    used.add(id);
    phases.push({
      id,
      name: MIGRATED_PHASE.name,
      duration: DOCUMENT_LIMITS.phaseDuration.default,
      notes: '',
      keyframes: {},
    });
  }
  const mainIds = new Set(phases.map((phase) => phase.id));

  const branches: Branch[] = [];
  for (const candidate of asArray(source.branches)) {
    if (branches.length >= DOCUMENT_LIMITS.branches) break;
    if (!isRecord(candidate)) continue;
    // En-tête seul (le schéma est strict : les phases sont nettoyées à part).
    const head = branchSchema
      .pick({ id: true, name: true, fromPhaseId: true })
      .safeParse({ id: candidate.id, name: candidate.name, fromPhaseId: candidate.fromPhaseId });
    if (!head.success || !mainIds.has(head.data.fromPhaseId) || used.has(head.data.id)) continue;
    used.add(head.data.id);
    const branchPhases = cleanPhases(candidate.phases);
    if (branchPhases.length === 0) continue;
    branches.push({ ...head.data, phases: branchPhases });
  }

  const repaired: BoardDocument = {
    schemaVersion: DOCUMENT_SCHEMA_VERSION,
    layers,
    elements,
    phases,
    branches,
  };
  // Garde-fou : le résultat respecte le schéma complet (sinon c'est un défaut ici).
  return boardDocumentSchema.parse(repaired);
}
