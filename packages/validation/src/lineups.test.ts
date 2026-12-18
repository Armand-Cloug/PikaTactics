import { describe, expect, it } from 'vitest';
import {
  createLineupSchema,
  externalLinkSchema,
  lineupListQuerySchema,
  parseSetpos,
  updateLineupSchema,
  updatePlaybookSchema,
  verifyLineupSchema,
  worldToRadar,
} from './index';

const valid = {
  title: 'Smoke Window depuis T spawn',
  mapSlug: 'dev-training-grounds',
  side: 'T',
  grenade: 'SMOKE',
  throw: { x: 512, y: 900 },
  landing: { x: 600, y: 400, floor: 'MAIN' },
};

describe('lineups', () => {
  it('accepte une lineup minimale et complète les valeurs par défaut', () => {
    const parsed = createLineupSchema.parse(valid);
    expect(parsed.throw.floor).toBe('MAIN');
    expect(parsed.difficulty).toBeUndefined();
  });

  it('refuse les types, positions et champs inconnus', () => {
    expect(createLineupSchema.safeParse({ ...valid, grenade: 'NUKE' }).success).toBe(false);
    expect(createLineupSchema.safeParse({ ...valid, throw: { x: -1, y: 0 } }).success).toBe(false);
    expect(createLineupSchema.safeParse({ ...valid, landing: { x: 2000, y: 0 } }).success).toBe(
      false,
    );
    expect(createLineupSchema.safeParse({ ...valid, authorId: 'x' }).success).toBe(false);
    expect(createLineupSchema.safeParse({ ...valid, title: 'a' }).success).toBe(false);
    expect(createLineupSchema.safeParse({ ...valid, instructions: 'a\u0007b' }).success).toBe(
      false,
    );
  });

  it('lit et valide une commande setpos', () => {
    const command =
      'setpos -1196.968750 -1468.031250 -105.968750;setang 3.234375 -88.373726 0.000000';
    expect(parseSetpos(command)).toEqual({
      x: -1196.96875,
      y: -1468.03125,
      z: -105.96875,
      pitch: 3.234375,
      yaw: -88.373726,
    });
    expect(parseSetpos('SETPOS 1 2 3')).toMatchObject({ x: 1, y: 2, z: 3, pitch: null });
    expect(parseSetpos('setpos 1 2')).toBeNull();
    expect(parseSetpos('setpos 1 2 3; quit')).toBeNull();
    expect(parseSetpos('setpos 1 2 3;setang 1 2 3; bind')).toBeNull();
    expect(createLineupSchema.safeParse({ ...valid, setpos: 'rcon_password x' }).success).toBe(
      false,
    );
    expect(createLineupSchema.parse({ ...valid, setpos: '' }).setpos).toBe('');
  });

  it('convertit des coordonnées du jeu vers le radar', () => {
    const calibration = { posX: -3230, posY: 1713, scale: 5 };
    expect(worldToRadar({ x: -3230, y: 1713 }, calibration)).toEqual({ x: 0, y: 0 });
    expect(worldToRadar({ x: -3230 + 5 * 512, y: 1713 - 5 * 256 }, calibration)).toEqual({
      x: 512,
      y: 256,
    });
    // Hors du radar ou calibration absurde : pas de conversion.
    expect(worldToRadar({ x: 9000, y: 0 }, calibration)).toBeNull();
    expect(worldToRadar({ x: 0, y: 0 }, { ...calibration, scale: 0 })).toBeNull();
  });

  it('n’accepte que des liens HTTPS publics', () => {
    expect(externalLinkSchema.safeParse('https://www.youtube.com/watch?v=abc').success).toBe(true);
    for (const link of [
      'http://www.youtube.com/watch?v=abc',
      'javascript:alert(1)',
      'https://user:pass@example.com/',
      'https://127.0.0.1/video',
      'https://[::1]/video',
      'https://localhost/video',
      'https://nas.local/video',
      'ftp://example.com/a',
    ]) {
      expect(externalLinkSchema.safeParse(link).success, link).toBe(false);
    }
  });

  it('mise à jour, vérification, filtres et playbook', () => {
    expect(updateLineupSchema.safeParse({}).success).toBe(false);
    expect(updateLineupSchema.safeParse({ status: 'PUBLISHED' }).success).toBe(true);
    expect(updateLineupSchema.safeParse({ verification: 'VERIFIED' }).success).toBe(false);
    expect(verifyLineupSchema.safeParse({ status: 'VERIFIED', note: 'ok' }).success).toBe(true);
    expect(verifyLineupSchema.safeParse({ status: 'OUTDATED' }).success).toBe(false);
    expect(lineupListQuerySchema.parse({ favorite: 'true', verification: 'OUTDATED' })).toEqual({
      favorite: true,
      verification: 'OUTDATED',
      sort: 'updated',
    });
    const id = 'abcdefghijklmnopqrstu';
    expect(
      updatePlaybookSchema.safeParse({ lineups: [{ lineupId: id }, { lineupId: id }] }).success,
    ).toBe(false);
    expect(updatePlaybookSchema.safeParse({ lineups: [{ lineupId: id }] }).success).toBe(true);
  });
});
