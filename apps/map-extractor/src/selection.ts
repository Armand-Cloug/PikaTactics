import { gameMapSlugSchema, type MapExtractionSkipReason } from '@pika-tactics/validation';
import { LOCALIZATION_FILE, OVERVIEW_DIR, RADAR_PATTERN } from './constants';

/** Fichiers de l'index VPK utiles à l'extraction (filtre appliqué pendant la lecture). */
export function isRelevantPath(path: string): boolean {
  return (
    RADAR_PATTERN.test(path) ||
    (path.startsWith(OVERVIEW_DIR) && path.endsWith('.txt')) ||
    path === LOCALIZATION_FILE
  );
}

export interface RadarPlan {
  /** Nom technique de la carte (de_mirage). */
  slug: string;
  radarPath: string;
  overviewPath: string | null;
}

export interface ExtractionPlan {
  radars: RadarPlan[];
  skipped: { name: string; reason: MapExtractionSkipReason }[];
}

/**
 * Radars à importer : un par carte (de_, cs_, ar_), niveau principal.
 * Les étages inférieurs (de_nuke_lower…) sont signalés et non importés :
 * le Tactical Board ne gère qu'un radar par carte (étages prévus en v0.3).
 * Les autres fichiers du dossier (aperçus d'atelier, défauts…) sont ignorés.
 */
export function planExtraction(paths: Iterable<string>): ExtractionPlan {
  const all = new Set(paths);
  const radars: RadarPlan[] = [];
  const skipped: ExtractionPlan['skipped'] = [];
  for (const path of [...all].sort()) {
    const match = RADAR_PATTERN.exec(path);
    const name = match?.[1];
    if (!name || !gameMapSlugSchema.safeParse(name).success) continue;
    if (name.endsWith('_lower')) {
      skipped.push({ name, reason: 'LOWER_LEVEL' });
      continue;
    }
    const overviewPath = `${OVERVIEW_DIR}${name}.txt`;
    radars.push({
      slug: name,
      radarPath: path,
      overviewPath: all.has(overviewPath) ? overviewPath : null,
    });
  }
  return { radars, skipped };
}

function derivedName(slug: string): string {
  const words = slug
    .split('_')
    .slice(1)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return words.join(' ').slice(0, 48) || slug;
}

/**
 * Noms affichés : fichier de langue du jeu, sinon dérivés du nom technique.
 * Le jeu donne parfois le même nom à deux variantes (de_ancient et
 * de_ancient_night : « Ancient ») : le nom du jeu reste à la carte au nom
 * technique le plus court, les autres prennent le nom dérivé (« Ancient Night »).
 */
export function displayNames(
  slugs: readonly string[],
  names: Map<string, string>,
): Map<string, string> {
  const fromGame = new Map<string, string>();
  for (const slug of slugs) {
    const name = names.get(slug)?.trim();
    if (name && name.length >= 2 && name.length <= 48) fromGame.set(slug, name);
  }
  const owner = new Map<string, string>();
  for (const [slug, name] of fromGame) {
    const key = name.toLowerCase();
    const current = owner.get(key);
    if (
      current === undefined ||
      slug.length < current.length ||
      (slug.length === current.length && slug < current)
    ) {
      owner.set(key, slug);
    }
  }
  return new Map(
    slugs.map((slug) => {
      const name = fromGame.get(slug);
      return [
        slug,
        name !== undefined && owner.get(name.toLowerCase()) === slug ? name : derivedName(slug),
      ];
    }),
  );
}
