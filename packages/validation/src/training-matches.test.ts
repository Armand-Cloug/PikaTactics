import { describe, expect, it } from 'vitest';
import { createMatchSchema, replaceMatchMapsSchema, seriesScore } from './matches';
import {
  monthRange,
  isTimeZone,
  utcToWallTime,
  wallTimeToUtc,
  timeZoneSchema,
  utcToWallDate,
} from './time';
import {
  createCheckpointSchema,
  createObjectiveSchema,
  createTrainingItemSchema,
  createTrainingSessionSchema,
  evaluateParticipantSchema,
  objectiveProgress,
  updateTrainingSessionSchema,
} from './training';
import {
  VETO_PRESETS,
  genericRule,
  initialMatchVeto,
  matchVetoIssues,
  playedMapsFromResult,
  presetFor,
  replayVeto,
  simulateVeto,
  suggestChoice,
  vetoRuleIssues,
  vetoRuleSchema,
  vetoSideOf,
  type MatchVeto,
} from './veto';

const POOL = ['map-a', 'map-b', 'map-c', 'map-d', 'map-e', 'map-f', 'map-g'];
const id = (n: number) => `c${String(n).padStart(24, '0')}`;

describe('fuseaux horaires', () => {
  it('valide les fuseaux IANA et refuse le reste', () => {
    expect(isTimeZone('Europe/Paris')).toBe(true);
    expect(isTimeZone('America/Argentina/Buenos_Aires')).toBe(true);
    expect(isTimeZone('UTC')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
    expect(isTimeZone('../etc/passwd')).toBe(false);
    expect(timeZoneSchema.safeParse('Europe/Paris').success).toBe(true);
    expect(timeZoneSchema.safeParse('GMT+2').success).toBe(false);
  });

  it('heure murale ↔ UTC, été et hiver', () => {
    expect(wallTimeToUtc('2026-07-01T21:00', 'Europe/Paris')?.toISOString()).toBe(
      '2026-07-01T19:00:00.000Z',
    );
    expect(wallTimeToUtc('2026-12-19T21:00', 'Europe/Paris')?.toISOString()).toBe(
      '2026-12-19T20:00:00.000Z',
    );
    expect(wallTimeToUtc('2026-12-19T21:00', 'America/New_York')?.toISOString()).toBe(
      '2026-12-20T02:00:00.000Z',
    );
    expect(utcToWallTime(new Date('2026-07-01T19:00:00Z'), 'Europe/Paris')).toBe(
      '2026-07-01T21:00',
    );
    expect(utcToWallDate(new Date('2026-12-19T23:30:00Z'), 'Europe/Paris')).toBe('2026-12-20');
  });

  it('changements d’heure : heure inexistante après le saut, heure ambiguë la plus tôt', () => {
    // Paris, 29/03/2026 : 02:00 → 03:00.
    expect(wallTimeToUtc('2026-03-29T02:30', 'Europe/Paris')?.toISOString()).toBe(
      '2026-03-29T01:30:00.000Z',
    );
    expect(wallTimeToUtc('2026-03-29T03:30', 'Europe/Paris')?.toISOString()).toBe(
      '2026-03-29T01:30:00.000Z',
    );
    expect(wallTimeToUtc('2026-03-29T01:30', 'Europe/Paris')?.toISOString()).toBe(
      '2026-03-29T00:30:00.000Z',
    );
    // Paris, 25/10/2026 : 02:30 existe deux fois.
    expect(wallTimeToUtc('2026-10-25T02:30', 'Europe/Paris')?.toISOString()).toBe(
      '2026-10-25T00:30:00.000Z',
    );
    // New York, 08/03/2026 : 02:00 → 03:00 ; 01/11/2026 : 01:30 deux fois.
    expect(wallTimeToUtc('2026-03-08T03:30', 'America/New_York')?.toISOString()).toBe(
      '2026-03-08T07:30:00.000Z',
    );
    expect(wallTimeToUtc('2026-03-08T02:30', 'America/New_York')?.toISOString()).toBe(
      '2026-03-08T07:30:00.000Z',
    );
    expect(wallTimeToUtc('2026-11-01T01:30', 'America/New_York')?.toISOString()).toBe(
      '2026-11-01T05:30:00.000Z',
    );
  });

  it('refuse les saisies invalides', () => {
    expect(wallTimeToUtc('2026-02-30T10:00', 'Europe/Paris')).toBeNull();
    expect(wallTimeToUtc('2026-13-01T10:00', 'Europe/Paris')).toBeNull();
    expect(wallTimeToUtc('demain', 'Europe/Paris')).toBeNull();
    expect(wallTimeToUtc('2026-01-01T10:00', 'Nowhere/Land')).toBeNull();
  });

  it('bornes d’un mois dans un fuseau', () => {
    const range = monthRange('2026-12', 'Europe/Paris');
    expect(range?.from.toISOString()).toBe('2026-11-30T23:00:00.000Z');
    expect(range?.to.toISOString()).toBe('2026-12-31T23:00:00.000Z');
    expect(monthRange('2026-13', 'Europe/Paris')).toBeNull();
  });
});

describe('veto : règles', () => {
  it('les exemples sont cohérents avec leur format et un pool de 7 cartes', () => {
    for (const preset of VETO_PRESETS) {
      expect(vetoRuleSchema.parse(preset.rule)).toEqual(preset.rule);
      expect(vetoRuleIssues(preset.rule, preset.format, preset.poolSize)).toEqual([]);
    }
  });

  it('signale un nombre de cartes jouées ou une taille de pool incohérents', () => {
    const rule = presetFor('BO1').rule;
    expect(vetoRuleIssues(rule, 'BO3', 7)).toEqual([
      { code: 'PLAYED_COUNT', expected: 3, actual: 1 },
    ]);
    expect(vetoRuleIssues(rule, 'BO1', 6)).toEqual([{ code: 'POOL_SIZE', expected: 7, actual: 6 }]);
  });

  it('règle générique pour un pool quelconque', () => {
    expect(vetoRuleIssues(genericRule('BO3', 9), 'BO3', 9)).toEqual([]);
    expect(vetoRuleIssues(genericRule('BO1', 1), 'BO1', 1)).toEqual([]);
    expect(genericRule('BO5', 3).steps).toEqual([]);
    expect(initialMatchVeto('BO3', POOL).rule.preset).toBe('bo3-ban-pick-ban');
    expect(initialMatchVeto('BO3', POOL.slice(0, 5)).rule.preset).toBeNull();
  });

  it('refuse une étape inconnue ou un champ supplémentaire', () => {
    expect(
      vetoRuleSchema.safeParse({
        version: 1,
        preset: null,
        steps: [{ team: 'THIRD', action: 'BAN' }],
        decider: null,
      }).success,
    ).toBe(false);
    expect(
      vetoRuleSchema.safeParse({ version: 1, preset: null, steps: [], decider: null, x: 1 })
        .success,
    ).toBe(false);
  });
});

describe('veto : rejeu, suggestions, simulation', () => {
  const bo3 = presetFor('BO3').rule;

  it('rejoue un veto BO3 complet et déduit les cartes jouées', () => {
    const { state, error } = replayVeto(bo3, POOL, [
      'map-a',
      'map-b',
      'map-c',
      'map-d',
      'map-e',
      'map-f',
    ]);
    expect(error).toBeNull();
    expect(state.complete).toBe(true);
    expect(state.next).toBeNull();
    expect(state.played).toEqual([
      { map: 'map-c', pickedBy: 'FIRST', side: 'OPPONENT' },
      { map: 'map-d', pickedBy: 'SECOND', side: 'OPPONENT' },
      { map: 'map-g', pickedBy: 'DECIDER', side: 'UNSPECIFIED' },
    ]);
  });

  it('arrête le rejeu à la première erreur', () => {
    expect(replayVeto(bo3, POOL, ['map-a', 'map-a']).error).toEqual({
      index: 1,
      code: 'MAP_UNAVAILABLE',
    });
    expect(replayVeto(bo3, POOL, ['de_inconnue']).error).toEqual({
      index: 0,
      code: 'UNKNOWN_MAP',
    });
    const tooMany = replayVeto(presetFor('BO1').rule, POOL, [...POOL]);
    expect(tooMany.error).toEqual({ index: 6, code: 'TOO_MANY_CHOICES' });
    const partial = replayVeto(bo3, POOL, ['map-a']);
    expect(partial.state.next).toEqual({
      index: 1,
      team: 'SECOND',
      action: 'BAN',
      side: 'UNSPECIFIED',
    });
    expect(partial.state.complete).toBe(false);
  });

  it('suggère un ban (moins souhaitée, non classées d’abord) et un pick (plus souhaitée)', () => {
    const preference = ['map-c', 'map-a', 'map-b'];
    expect(suggestChoice(POOL, 'PICK', preference)).toBe('map-c');
    expect(suggestChoice(POOL, 'BAN', preference)).toBe('map-d');
    expect(suggestChoice(['map-a', 'map-b', 'map-c'], 'BAN', preference)).toBe('map-b');
    expect(suggestChoice([], 'BAN', preference)).toBeNull();
  });

  it('simule le veto à partir des préférences des deux équipes', () => {
    const ours = ['map-a', 'map-b', 'map-c', 'map-d', 'map-e', 'map-f', 'map-g'];
    const theirs = ['map-g', 'map-f', 'map-e', 'map-d', 'map-c', 'map-b', 'map-a'];
    const simulation = simulateVeto(bo3, POOL, { starter: 'US', ours, theirs });
    expect(simulation.error).toBeNull();
    expect(simulation.waitingFor).toBeNull();
    // Nous banissons notre pire (g), eux leur pire (a), nous prenons b, eux f, etc.
    expect(simulation.choices).toEqual(['map-g', 'map-a', 'map-b', 'map-f', 'map-e', 'map-c']);
    expect(simulation.state.played.map((entry) => entry.map)).toEqual(['map-b', 'map-f', 'map-d']);
  });

  it('s’arrête quand l’adversaire n’a pas de préférences, et respecte les choix fixés', () => {
    const simulation = simulateVeto(bo3, POOL, {
      starter: 'THEM',
      ours: ['map-a'],
      theirs: [],
      fixed: ['map-c'],
    });
    expect(simulation.choices).toEqual(['map-c', 'map-b']);
    expect(simulation.waitingFor).toMatchObject({ index: 2, team: 'FIRST', actor: 'THEM' });
    expect(vetoSideOf('SECOND', 'THEM')).toBe('US');
  });
});

describe('veto : document du match', () => {
  const base = (): MatchVeto => initialMatchVeto('BO3', POOL);

  it('détecte un plan hors pool et un résultat incomplet ou sans équipe de départ', () => {
    const veto = base();
    veto.plan.ours = ['de_ailleurs'];
    veto.result = ['map-a'];
    const codes = matchVetoIssues(veto, 'BO3').map((issue) => issue.code);
    expect(codes).toEqual(['PLAN_OUTSIDE_POOL', 'RESULT_WITHOUT_STARTER', 'RESULT_INCOMPLETE']);
  });

  it('déduit les cartes jouées (nous / eux / restante) du veto réel', () => {
    const veto = base();
    veto.starter = 'THEM';
    veto.result = ['map-a', 'map-b', 'map-c', 'map-d', 'map-e', 'map-f'];
    expect(matchVetoIssues(veto, 'BO3')).toEqual([]);
    expect(playedMapsFromResult(veto)).toEqual([
      { map: 'map-c', pickedBy: 'THEM' },
      { map: 'map-d', pickedBy: 'US' },
      { map: 'map-g', pickedBy: 'DECIDER' },
    ]);
    veto.result = ['map-a'];
    expect(playedMapsFromResult(veto)).toBeNull();
  });
});

describe('Training Center : schémas', () => {
  it('session : valeurs par défaut, bornes et dates', () => {
    const parsed = createTrainingSessionSchema.parse({
      title: 'Exécutions B',
      startsAt: '2026-12-20T19:00:00.000Z',
    });
    expect(parsed).toMatchObject({ kind: 'PRACTICE', durationMinutes: 120 });
    expect(
      createTrainingSessionSchema.safeParse({ title: 'X', startsAt: '2026-12-20T19:00:00Z' })
        .success,
    ).toBe(false);
    expect(
      createTrainingSessionSchema.safeParse({ title: 'Séance', startsAt: '2019-12-31T23:00:00Z' })
        .success,
    ).toBe(false);
    expect(
      createTrainingSessionSchema.safeParse({ title: 'Séance', startsAt: '2026-12-20 19:00' })
        .success,
    ).toBe(false);
    expect(
      createTrainingSessionSchema.safeParse({
        title: 'Séance',
        startsAt: '2026-12-20T19:00:00+01:00',
        participantIds: [id(1), id(1)],
      }).success,
    ).toBe(false);
    expect(updateTrainingSessionSchema.safeParse({}).success).toBe(false);
  });

  it('élément de plan : ressource ou titre selon le type', () => {
    expect(createTrainingItemSchema.safeParse({ kind: 'FREE' }).success).toBe(false);
    expect(
      createTrainingItemSchema.safeParse({ kind: 'FREE', title: 'Échauffement' }).success,
    ).toBe(true);
    expect(createTrainingItemSchema.safeParse({ kind: 'STRATEGY' }).success).toBe(false);
    expect(createTrainingItemSchema.safeParse({ kind: 'STRATEGY', refId: id(2) }).success).toBe(
      true,
    );
    expect(
      createTrainingItemSchema.safeParse({ kind: 'FREE', title: 'Libre', refId: id(2) }).success,
    ).toBe(false);
  });

  it('évaluation : échelle 1 à 5', () => {
    expect(evaluateParticipantSchema.safeParse({ rating: 0 }).success).toBe(false);
    expect(evaluateParticipantSchema.safeParse({ rating: 6 }).success).toBe(false);
    expect(evaluateParticipantSchema.safeParse({ rating: 4, attendance: 'LATE' }).success).toBe(
      true,
    );
    expect(evaluateParticipantSchema.safeParse({}).success).toBe(false);
  });

  it('objectif : cible requise si chiffré, métrique Leetify réservée aux objectifs individuels chiffrés', () => {
    expect(createObjectiveSchema.safeParse({ title: 'Cible', measure: 'NUMERIC' }).success).toBe(
      false,
    );
    expect(
      createObjectiveSchema.safeParse({
        title: 'Aim',
        measure: 'NUMERIC',
        target: 70,
        leetifyMetric: 'rating.aim',
      }).success,
    ).toBe(false);
    expect(
      createObjectiveSchema.safeParse({
        title: 'Aim',
        memberId: id(3),
        measure: 'NUMERIC',
        target: 70,
        leetifyMetric: 'rating.aim',
      }).success,
    ).toBe(true);
    expect(
      createObjectiveSchema.safeParse({
        title: 'Aim',
        memberId: id(3),
        leetifyMetric: 'rating.aim',
      }).success,
    ).toBe(false);
    expect(
      createObjectiveSchema.safeParse({
        title: 'Inconnue',
        memberId: id(3),
        measure: 'NUMERIC',
        target: 1,
        leetifyMetric: 'stats.inventee',
      }).success,
    ).toBe(false);
    expect(createCheckpointSchema.safeParse({ recordedOn: '2026-12-19', value: 3 }).success).toBe(
      true,
    );
    expect(createCheckpointSchema.safeParse({ recordedOn: '19/12/2026' }).success).toBe(false);
  });

  it('progression : méthode explicite, bornée, indéfinie sans données', () => {
    expect(objectiveProgress(10, 20, 15)).toBe(0.5);
    expect(objectiveProgress(10, 20, 25)).toBe(1);
    expect(objectiveProgress(10, 20, 5)).toBe(0);
    expect(objectiveProgress(300, 200, 250)).toBe(0.5);
    expect(objectiveProgress(null, 20, 15)).toBeNull();
    expect(objectiveProgress(10, 10, 15)).toBeNull();
    expect(objectiveProgress(10, 20, null)).toBeNull();
  });
});

describe('Match Center : schémas', () => {
  it('match : format par défaut, pool sans doublon', () => {
    expect(
      createMatchSchema.parse({ opponentName: 'Adversaire', scheduledAt: '2026-12-21T20:00:00Z' })
        .format,
    ).toBe('BO1');
    expect(
      createMatchSchema.safeParse({
        opponentName: 'Adversaire',
        scheduledAt: '2026-12-21T20:00:00Z',
        pool: ['map-a', 'map-a'],
      }).success,
    ).toBe(false);
    expect(
      createMatchSchema.safeParse({
        opponentName: 'Adversaire',
        scheduledAt: '2026-12-21T20:00:00Z',
        format: 'BO7',
      }).success,
    ).toBe(false);
  });

  it('cartes : cinq au plus', () => {
    expect(
      replaceMatchMapsSchema.safeParse({ maps: POOL.slice(0, 6).map((mapSlug) => ({ mapSlug })) })
        .success,
    ).toBe(false);
  });

  it('score de la série d’après les scores saisis', () => {
    expect(
      seriesScore([
        { scoreUs: 13, scoreThem: 9 },
        { scoreUs: 11, scoreThem: 13 },
        { scoreUs: 13, scoreThem: 5 },
        { scoreUs: null, scoreThem: null },
      ]),
    ).toEqual({ us: 2, them: 1 });
  });
});
