import { createDefaultDocument } from '@pika-tactics/tactical-engine';
import { describe, expect, it } from 'vitest';
import {
  createGameMapSchema,
  createStrategySchema,
  gameMapSlugSchema,
  mapCalloutsSchema,
  mapSlugSchema,
  strategyDocumentSchema,
  strategyTagsSchema,
  updateGameMapSchema,
  updateStrategySchema,
} from './index';

const document = () =>
  createDefaultDocument({ players: 'Joueurs', utility: 'Utilitaires', notes: 'Annotations' });

describe('cartes', () => {
  it('nom technique du jeu', () => {
    expect(gameMapSlugSchema.safeParse('de_mirage').success).toBe(true);
    expect(gameMapSlugSchema.safeParse('cs_office').success).toBe(true);
    for (const value of ['mirage', 'de-mirage', 'de_', '../de_x', 'DE_MIRAGE']) {
      expect(gameMapSlugSchema.safeParse(value).success).toBe(false);
    }
    expect(mapSlugSchema.safeParse('dev-training-grounds').success).toBe(true);
    expect(mapSlugSchema.safeParse('de_mirage').success).toBe(true);
  });

  it('callouts : identifiants uniques, coordonnées bornées, champs stricts', () => {
    const callout = { id: 'mid', label: { fr: 'Milieu', en: 'Mid' }, x: 10, y: 20 };
    expect(mapCalloutsSchema.safeParse([callout]).success).toBe(true);
    expect(mapCalloutsSchema.safeParse([callout, callout]).success).toBe(false);
    expect(mapCalloutsSchema.safeParse([{ ...callout, x: 2000 }]).success).toBe(false);
    expect(mapCalloutsSchema.safeParse([{ ...callout, color: 'red' }]).success).toBe(false);
    expect(
      mapCalloutsSchema.safeParse([{ ...callout, label: { fr: '', en: 'Mid' } }]).success,
    ).toBe(false);
  });

  it('provenance et calibration', () => {
    expect(
      createGameMapSchema.safeParse({
        slug: 'de_mirage',
        name: 'Mirage',
        sourcePath: 'panorama/images/overheadmaps/de_mirage_radar_psd.png',
        extractedAt: '2026-12-17',
        overviewScale: 5,
      }).success,
    ).toBe(true);
    expect(
      createGameMapSchema.safeParse({ slug: 'de_mirage', name: 'M', active: true }).success,
    ).toBe(false);
    expect(updateGameMapSchema.safeParse({}).success).toBe(false);
    expect(updateGameMapSchema.safeParse({ overviewScale: 0 }).success).toBe(false);
  });
});

describe('stratégies', () => {
  it('tags normalisés, dédupliqués, limités', () => {
    expect(strategyTagsSchema.parse([' Rush ', 'rush', 'Exec B'])).toEqual(['rush', 'exec b']);
    expect(strategyTagsSchema.safeParse(Array.from({ length: 9 }, (_, i) => `t${i}`)).success).toBe(
      false,
    );
    expect(strategyTagsSchema.safeParse(['<script>']).success).toBe(false);
  });

  it('création : document facultatif mais valide', () => {
    const base = { title: 'Exec A', mapSlug: 'dev-training-grounds', side: 'T' };
    expect(createStrategySchema.safeParse(base).success).toBe(true);
    expect(createStrategySchema.safeParse({ ...base, document: document() }).success).toBe(true);
    expect(createStrategySchema.safeParse({ ...base, side: 'SPEC' }).success).toBe(false);
    expect(createStrategySchema.safeParse({ ...base, document: { layers: [] } }).success).toBe(
      false,
    );
  });

  it('mise à jour : révision obligatoire et au moins une modification', () => {
    expect(updateStrategySchema.safeParse({ title: 'X2' }).success).toBe(false);
    expect(updateStrategySchema.safeParse({ revision: 3 }).success).toBe(false);
    expect(updateStrategySchema.safeParse({ revision: 3, status: 'PUBLISHED' }).success).toBe(true);
  });

  it('document : taille sérialisée limitée', () => {
    const big = document();
    const layerId = big.layers[0]?.id ?? '';
    const elements = Array.from({ length: 600 }, (_, index) => ({
      id: `p${index}`,
      layerId,
      type: 'path' as const,
      points: Array.from({ length: 800 }, (__, n) => (n * 7.123456) % 1024),
      color: 'amber' as const,
      width: 3,
      dashed: false,
      arrow: false,
    }));
    expect(strategyDocumentSchema.safeParse({ ...big, elements }).success).toBe(false);
  });
});
