import * as Y from 'yjs';
import type { BoardDocument } from './document';
import { repairDocument } from './repair';

/**
 * Représentation collaborative (Yjs) du document tactique (ADR 0016).
 *
 * Racine : `Y.Map` « board ». Les listes d'objets à identifiant (calques,
 * éléments, phases, variantes, phases d'une variante) sont des `Y.Array` de
 * `Y.Map` : deux éditeurs qui modifient des éléments différents, ou des
 * champs différents d'un même élément, ne s'écrasent pas. Les images clés
 * d'une phase sont une `Y.Map` (élément → image clé). Les autres valeurs
 * (coordonnées, textes, tracés, trajectoires) sont atomiques : la dernière
 * écriture l'emporte.
 *
 * Écrire = comparer le document voulu à l'état Yjs et n'émettre que les
 * différences. Lire = convertir en JSON puis réparer (`repairDocument`) : le
 * résultat est toujours un document valide, identique partout.
 */
export const BOARD_ROOT = 'board';

interface Spec {
  /** Listes d'objets à identifiant (clé → spécification des éléments). */
  lists?: Record<string, Spec>;
  /** Dictionnaires de valeurs atomiques. */
  records?: readonly string[];
}

const PHASE_SPEC: Spec = { records: ['keyframes'] };
const ROOT_SPEC: Spec = {
  lists: {
    layers: {},
    elements: {},
    phases: PHASE_SPEC,
    branches: { lists: { phases: PHASE_SPEC } },
  },
};

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Item = Record<string, unknown> & { id: string };

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, index) => deepEqual(value, b[index]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left).filter((key) => left[key] !== undefined);
  const other = Object.keys(right).filter((key) => right[key] !== undefined);
  return keys.length === other.length && keys.every((key) => deepEqual(left[key], right[key]));
}

function idOf(value: unknown): string | undefined {
  if (value instanceof Y.Map) {
    const id = value.get('id');
    return typeof id === 'string' ? id : undefined;
  }
  return undefined;
}

/**
 * Nouvel objet Yjs construit d'un bloc : un type pas encore attaché au
 * document ne doit pas être relu (Yjs l'interdit).
 */
function buildMap(item: Record<string, unknown>, spec: Spec): Y.Map<unknown> {
  const entries: [string, unknown][] = [];
  for (const [key, entry] of Object.entries(item)) {
    if (entry === undefined) continue;
    const listSpec = spec.lists?.[key];
    if (listSpec) entries.push([key, buildList(entry, listSpec)]);
    else if (spec.records?.includes(key)) entries.push([key, buildRecord(entry)]);
    else entries.push([key, entry]);
  }
  return new Y.Map<unknown>(entries);
}

function buildList(value: unknown, spec: Spec): Y.Array<unknown> {
  const items = Array.isArray(value) ? (value as Item[]) : [];
  const list = new Y.Array<unknown>();
  list.insert(
    0,
    items.map((item) => buildMap(item, spec)),
  );
  return list;
}

function buildRecord(value: unknown): Y.Map<unknown> {
  const entries = Object.entries((value ?? {}) as Record<string, unknown>).filter(
    ([, entry]) => entry !== undefined,
  );
  return new Y.Map<unknown>(entries);
}

function syncRecord(target: Y.Map<unknown>, value: Record<string, unknown>) {
  for (const key of [...target.keys()]) {
    if (value[key] === undefined) target.delete(key);
  }
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) continue;
    if (!deepEqual(target.get(key), entry)) target.set(key, entry as Json);
  }
}

function syncMap(target: Y.Map<unknown>, value: Record<string, unknown>, spec: Spec) {
  for (const key of [...target.keys()]) {
    if (value[key] === undefined) target.delete(key);
  }
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) continue;
    const listSpec = spec.lists?.[key];
    if (listSpec) {
      const list = target.get(key);
      if (list instanceof Y.Array) {
        syncList(list, Array.isArray(entry) ? (entry as Item[]) : [], listSpec);
      } else target.set(key, buildList(entry, listSpec));
    } else if (spec.records?.includes(key)) {
      const record = target.get(key);
      if (record instanceof Y.Map) {
        syncRecord(record, (entry ?? {}) as Record<string, unknown>);
      } else target.set(key, buildRecord(entry));
    } else if (!deepEqual(target.get(key), entry)) {
      target.set(key, entry as Json);
    }
  }
}

/** Plus longue sous-suite croissante (indices dans `values`). */
function longestIncreasing(values: number[]): Set<number> {
  const tails: number[] = [];
  const previous = new Array<number>(values.length).fill(-1);
  values.forEach((value, index) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((values[tails[middle] ?? 0] ?? 0) < value) low = middle + 1;
      else high = middle;
    }
    if (low > 0) previous[index] = tails[low - 1] ?? -1;
    tails[low] = index;
  });
  const kept = new Set<number>();
  let cursor = tails.at(-1) ?? -1;
  while (cursor !== -1) {
    kept.add(cursor);
    cursor = previous[cursor] ?? -1;
  }
  return kept;
}

/**
 * Aligne une liste Yjs sur la liste voulue : suppressions, puis conservation
 * du plus grand nombre d'objets déjà à leur place relative (les objets
 * déplacés sont recréés : Yjs n'a pas d'opération de déplacement), insertions,
 * et mise à jour champ par champ des objets conservés.
 */
function syncList(target: Y.Array<unknown>, items: Item[], spec: Spec) {
  const wanted = new Map(items.map((item, index) => [item.id, index]));
  // 1. Retirer les objets absents, les valeurs étrangères, puis les doublons
  //    (deux déplacements concurrents du même objet le dupliquent).
  const keep = new Set<string>();
  for (let index = target.length - 1; index >= 0; index -= 1) {
    const id = idOf(target.get(index));
    if (id === undefined || !wanted.has(id)) target.delete(index, 1);
  }
  for (let index = 0; index < target.length; index += 1) {
    const id = idOf(target.get(index));
    if (id !== undefined && keep.has(id)) {
      target.delete(index, 1);
      index -= 1;
    } else if (id !== undefined) keep.add(id);
  }
  // 2. Conserver la plus longue suite déjà dans l'ordre voulu, recréer le reste.
  const order = target.map((value) => wanted.get(idOf(value) ?? '') ?? -1);
  const stable = longestIncreasing(order);
  for (let index = target.length - 1; index >= 0; index -= 1) {
    if (!stable.has(index)) target.delete(index, 1);
  }
  // 3. Insérer les manquants, mettre à jour les présents.
  items.forEach((item, index) => {
    const current = index < target.length ? target.get(index) : undefined;
    if (current instanceof Y.Map && idOf(current) === item.id) {
      syncMap(current, item, spec);
    } else {
      target.insert(index, [buildMap(item, spec)]);
    }
  });
  if (target.length > items.length) target.delete(items.length, target.length - items.length);
}

/** Racine collaborative du document dans un `Y.Doc`. */
export function boardRoot(doc: Y.Doc): Y.Map<unknown> {
  return doc.getMap<unknown>(BOARD_ROOT);
}

/** Aucun contenu (document jamais initialisé). */
export function isBoardEmpty(doc: Y.Doc): boolean {
  return boardRoot(doc).size === 0;
}

/**
 * Écrit `document` dans `doc` en n'émettant que les différences, dans une
 * seule transaction (une étape d'annulation, un seul message réseau).
 */
export function writeBoardDocument(doc: Y.Doc, document: BoardDocument, origin?: unknown): void {
  doc.transact(() => {
    syncMap(boardRoot(doc), document as unknown as Record<string, unknown>, ROOT_SPEC);
  }, origin);
}

/** Document tactique (réparé, toujours valide) décrit par l'état Yjs. */
export function readBoardDocument(doc: Y.Doc): BoardDocument {
  return repairDocument(boardRoot(doc).toJSON());
}

/** Nouvel état Yjs contenant `document` (création, compaction). */
export function encodeBoardDocument(document: BoardDocument): Uint8Array {
  const doc = new Y.Doc();
  writeBoardDocument(doc, document);
  const state = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return state;
}
