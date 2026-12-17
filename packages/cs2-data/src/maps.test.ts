import { describe, expect, it } from 'vitest';
import { MAPS, getMap, polygonArea, validateMapDefinition } from './index';
import { devTrainingGrounds } from './maps/dev-training-grounds';

describe('référentiel cartographique', () => {
  it('toutes les cartes sont valides et uniques', () => {
    const ids = MAPS.map((map) => map.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const map of MAPS) expect(validateMapDefinition(map)).toMatchObject({ ok: true });
  });

  it("aucune carte officielle n'est livrée sans licence vérifiée", () => {
    for (const map of MAPS) {
      if (map.kind === 'licensed') {
        expect(map.background.license.length).toBeGreaterThan(1);
        expect(map.background.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      } else {
        expect(map.background).toBeNull();
        expect(map.name.fr).toContain('fictif');
        expect(map.name.en).toContain('fictional');
      }
    }
  });

  it('getMap', () => {
    expect(getMap('dev-training-grounds')?.kind).toBe('fictional');
    expect(getMap('de_dust2')).toBeUndefined();
  });

  it('refuse une carte sous licence sans provenance', () => {
    const result = validateMapDefinition({
      ...devTrainingGrounds,
      kind: 'licensed',
      gameMapId: 'de_test',
      background: null,
    });
    expect(result.ok).toBe(false);
  });

  it('refuse des coordonnées hors repère, un polygone dégénéré, des doublons', () => {
    const [first, second, ...rest] = devTrainingGrounds.callouts;
    if (!first || !second) throw new Error('fixture incomplète');

    const outOfBounds = {
      ...devTrainingGrounds,
      callouts: [{ ...first, polygon: [[2000, 10], ...first.polygon.slice(1)] }, second, ...rest],
    };
    expect(validateMapDefinition(outOfBounds).ok).toBe(false);

    const degenerate = {
      ...devTrainingGrounds,
      callouts: [
        {
          ...first,
          polygon: [
            [10, 10],
            [20, 20],
            [30, 30],
          ],
        },
        second,
        ...rest,
      ],
    };
    expect(validateMapDefinition(degenerate).ok).toBe(false);

    const duplicate = {
      ...devTrainingGrounds,
      callouts: [first, { ...second, id: first.id }, ...rest],
    };
    const result = validateMapDefinition(duplicate);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join()).toContain('dupliqué');
  });

  it('exige un spawn par camp et au moins un site', () => {
    const noSpawn = {
      ...devTrainingGrounds,
      zones: devTrainingGrounds.zones.filter((zone) => zone.type !== 'ct-spawn'),
    };
    expect(validateMapDefinition(noSpawn).ok).toBe(false);
  });

  it('aire de polygone (lacet)', () => {
    expect(
      Math.abs(
        polygonArea([
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
        ]),
      ),
    ).toBe(100);
  });
});
