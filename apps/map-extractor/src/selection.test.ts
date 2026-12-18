import { describe, expect, it } from 'vitest';
import { displayNames, isRelevantPath, planExtraction } from './selection';

describe('sélection des radars', () => {
  const paths = [
    'panorama/images/overheadmaps/de_test_radar_psd.vtex_c',
    'panorama/images/overheadmaps/de_test_lower_radar_psd.vtex_c',
    'panorama/images/overheadmaps/cs_demo_radar_psd.vtex_c',
    'panorama/images/overheadmaps/de_test_radar_tga.vtex_c',
    'panorama/images/overheadmaps/workshop_preview_radar_psd.vtex_c',
    'panorama/images/overheadmaps/default_png.vtex_c',
    'resource/overviews/de_test.txt',
    'resource/csgo_english.txt',
  ];

  it('filtre les chemins utiles de l’index', () => {
    expect(paths.filter(isRelevantPath)).toEqual([
      'panorama/images/overheadmaps/de_test_radar_psd.vtex_c',
      'panorama/images/overheadmaps/de_test_lower_radar_psd.vtex_c',
      'panorama/images/overheadmaps/cs_demo_radar_psd.vtex_c',
      'panorama/images/overheadmaps/workshop_preview_radar_psd.vtex_c',
      'resource/overviews/de_test.txt',
      'resource/csgo_english.txt',
    ]);
    expect(isRelevantPath('resource/overviews/de_test.vtex_c')).toBe(false);
  });

  it('un radar par carte, étage inférieur rattaché, autres fichiers ignorés', () => {
    expect(planExtraction(paths)).toEqual({
      radars: [
        {
          slug: 'cs_demo',
          radarPath: 'panorama/images/overheadmaps/cs_demo_radar_psd.vtex_c',
          overviewPath: null,
          lowerPath: null,
        },
        {
          slug: 'de_test',
          radarPath: 'panorama/images/overheadmaps/de_test_radar_psd.vtex_c',
          overviewPath: 'resource/overviews/de_test.txt',
          lowerPath: 'panorama/images/overheadmaps/de_test_lower_radar_psd.vtex_c',
        },
      ],
      skipped: [],
    });
  });

  it('étage inférieur sans carte principale : signalé', () => {
    expect(
      planExtraction(['panorama/images/overheadmaps/de_orphan_lower_radar_psd.vtex_c']),
    ).toEqual({ radars: [], skipped: [{ name: 'de_orphan_lower', reason: 'LOWER_LEVEL' }] });
  });

  it('nom affiché du jeu, sinon dérivé du nom technique', () => {
    const names = displayNames(['de_test', 'de_unknown_map'], new Map([['de_test', 'Test Site']]));
    expect(Object.fromEntries(names)).toEqual({
      de_test: 'Test Site',
      de_unknown_map: 'Unknown Map',
    });
  });

  it('même nom pour deux variantes : nom du jeu à la carte principale seulement', () => {
    const names = displayNames(
      ['de_ancient_night', 'de_ancient', 'ar_shoots'],
      new Map([
        ['de_ancient', 'Ancient'],
        ['de_ancient_night', 'ancient'],
        ['ar_shoots', 'Shoots (Day)'],
      ]),
    );
    expect(Object.fromEntries(names)).toEqual({
      de_ancient_night: 'Ancient Night',
      de_ancient: 'Ancient',
      ar_shoots: 'Shoots (Day)',
    });
  });
});
