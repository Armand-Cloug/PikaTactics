import { COORDINATE_SPACE } from '@pika-tactics/cs2-data';
import type { MapMarkerKind } from '@pika-tactics/validation';

/**
 * Lecture des fichiers texte KeyValues de Valve (format « KV1 ») :
 * "clé" "valeur", sections "clé" { ... }, commentaires //.
 */
export type KeyValues = { [key: string]: string | KeyValues };

export class KeyValuesError extends Error {
  override readonly name = 'KeyValuesError';
}

type Token = { type: 'string'; value: string } | { type: 'open' } | { type: 'close' };

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index] ?? '';
    if (/\s/.test(char)) {
      index += 1;
    } else if (char === '/' && text[index + 1] === '/') {
      const end = text.indexOf('\n', index);
      index = end === -1 ? text.length : end + 1;
    } else if (char === '{') {
      tokens.push({ type: 'open' });
      index += 1;
    } else if (char === '}') {
      tokens.push({ type: 'close' });
      index += 1;
    } else if (char === '"') {
      let value = '';
      index += 1;
      for (;;) {
        if (index >= text.length) throw new KeyValuesError('Chaîne non terminée');
        const current = text[index] ?? '';
        if (current === '\\' && index + 1 < text.length) {
          const next = text[index + 1] ?? '';
          value += next === 'n' ? '\n' : next === 't' ? '\t' : next;
          index += 2;
        } else if (current === '"') {
          index += 1;
          break;
        } else {
          value += current;
          index += 1;
        }
      }
      tokens.push({ type: 'string', value });
    } else {
      // Mot sans guillemets (toléré par le format) ou directive conditionnelle [$X360].
      let end = index;
      while (end < text.length && !/[\s{}"]/.test(text[end] ?? '')) end += 1;
      const word = text.slice(index, end);
      index = end;
      if (!(word.startsWith('[') && word.endsWith(']')))
        tokens.push({ type: 'string', value: word });
    }
  }
  return tokens;
}

/**
 * Analyse un texte KV1 ; les clés sont mises en minuscules (le format y est
 * insensible). Avec `merge`, les sections répétées sont fusionnées (fichiers
 * comme `items_game.txt`) ; sinon la dernière occurrence l'emporte.
 */
export function parseKeyValues(text: string, options: { merge?: boolean } = {}): KeyValues {
  const tokens = tokenize(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  let position = 0;

  function section(depth: number): KeyValues {
    if (depth > 32) throw new KeyValuesError('Imbrication trop profonde');
    const result: KeyValues = {};
    while (position < tokens.length) {
      const token = tokens[position];
      if (!token) break;
      if (token.type === 'close') {
        if (depth === 0) throw new KeyValuesError('Accolade fermante inattendue');
        position += 1;
        return result;
      }
      if (token.type !== 'string') throw new KeyValuesError('Clé attendue');
      position += 1;
      const next = tokens[position];
      if (!next) throw new KeyValuesError('Valeur manquante');
      const key = token.value.toLowerCase();
      if (next.type === 'open') {
        position += 1;
        const value = section(depth + 1);
        const existing = result[key];
        result[key] =
          options.merge && existing && typeof existing === 'object'
            ? mergeSections(existing, value)
            : value;
      } else if (next.type === 'string') {
        position += 1;
        result[key] = next.value;
      } else {
        throw new KeyValuesError('Valeur attendue');
      }
    }
    if (depth > 0) throw new KeyValuesError('Section non terminée');
    return result;
  }

  return section(0);
}

function mergeSections(target: KeyValues, source: KeyValues): KeyValues {
  for (const [key, value] of Object.entries(source)) {
    const existing = target[key];
    target[key] =
      existing && typeof existing === 'object' && typeof value === 'object'
        ? mergeSections(existing, value)
        : value;
  }
  return target;
}

/** Texte d'un fichier du jeu : UTF-8, ou UTF-16 LE avec marque d'ordre. */
export function decodeGameText(buffer: Buffer): string {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString('utf16le');
  }
  return buffer.toString('utf8');
}

export interface OverviewData {
  posX: number;
  posY: number;
  scale: number;
  markers: { kind: MapMarkerKind; x: number; y: number }[];
}

const MARKER_KEYS: Record<MapMarkerKind, string> = {
  'ct-spawn': 'ctspawn',
  't-spawn': 'tspawn',
  'bomb-a': 'bomba',
  'bomb-b': 'bombb',
};

function numberOf(section: KeyValues, key: string): number | null {
  const value = section[key];
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Fichier resource/overviews/<carte>.txt : calibration du radar (pos_x,
 * pos_y, scale) et positions officielles des spawns et sites (0 à 1 sur
 * l'image), converties dans le repère 1024 × 1024.
 */
export function parseOverview(text: string): OverviewData | null {
  const root = parseKeyValues(text);
  const section = Object.values(root).find(
    (value): value is KeyValues => typeof value !== 'string',
  );
  if (!section) return null;
  const posX = numberOf(section, 'pos_x');
  const posY = numberOf(section, 'pos_y');
  const scale = numberOf(section, 'scale');
  if (posX === null || posY === null || scale === null || scale <= 0) return null;

  const markers: OverviewData['markers'] = [];
  for (const [kind, prefix] of Object.entries(MARKER_KEYS) as [MapMarkerKind, string][]) {
    const x = numberOf(section, `${prefix}_x`);
    const y = numberOf(section, `${prefix}_y`);
    if (x === null || y === null || x < 0 || x > 1 || y < 0 || y > 1) continue;
    markers.push({
      kind,
      x: Math.round(x * COORDINATE_SPACE.width * 10) / 10,
      y: Math.round(y * COORDINATE_SPACE.height * 10) / 10,
    });
  }
  return { posX, posY, scale, markers };
}

/** Noms affichés des cartes (clés SFUI_Map_<carte> du fichier de langue anglais). */
export function parseMapNames(text: string): Map<string, string> {
  const names = new Map<string, string>();
  const pattern = /"SFUI_Map_([A-Za-z0-9_]+)"\s+"([^"\r\n]{1,64})"/g;
  for (const match of text.matchAll(pattern)) {
    const [, slug, name] = match;
    if (slug && name && !names.has(slug.toLowerCase())) names.set(slug.toLowerCase(), name.trim());
  }
  return names;
}
