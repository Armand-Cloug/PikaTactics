import { createHash } from 'node:crypto';
import { FIXTURE_RULES } from '@pika-tactics/economy-engine/fixture';
import {
  questionContentSchema,
  type AnswerContent,
  type QuestionContent,
} from '@pika-tactics/validation';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createHarness, createUser, resetData, type Harness } from './harness';

const FICTIONAL = 'dev-training-grounds';
const OLD = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

type User = Awaited<ReturnType<typeof createUser>>;
type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/** Bonne réponse calculée à partir du contenu stocké (jamais exposé par l'API avant la réponse). */
function correctAnswer(content: QuestionContent): AnswerContent {
  switch (content.type) {
    case 'SINGLE':
    case 'CALLOUT':
      return { type: content.type, choice: content.correct };
    case 'MULTIPLE':
      return { type: 'MULTIPLE', choices: content.correct };
    case 'MAP_POINT': {
      const zone = content.zones[0];
      if (!zone) throw new Error('zone absente');
      return { type: 'MAP_POINT', x: zone.x, y: zone.y, floor: content.floor };
    }
    case 'MATCHING':
      return {
        type: 'MATCHING',
        pairs: content.pairs.map((pair) => ({ left: pair.id, right: pair.rightKey ?? '' })),
      };
    case 'NUMERIC':
      return { type: 'NUMERIC', value: content.value };
    case 'FREE_TEXT':
      return { type: 'FREE_TEXT', text: content.accepted[0] ?? '' };
    case 'BUY':
      return { type: 'BUY', items: content.example };
  }
}

const QUESTIONS = [
  {
    prompt: 'Combien de joueurs par équipe ?',
    explanation: 'Cinq contre cinq.',
    content: {
      type: 'SINGLE',
      choices: [
        { id: 'a', label: '4' },
        { id: 'b', label: '5' },
      ],
      correct: 'b',
    },
  },
  {
    prompt: 'Cliquez sur la zone d’entrée.',
    content: {
      type: 'MAP_POINT',
      mapSlug: FICTIONAL,
      zones: [{ x: 500, y: 500, radius: 60 }],
    },
  },
  {
    prompt: 'Nom de la grenade qui bloque la vue ?',
    content: { type: 'FREE_TEXT', accepted: ['smoke', 'fumigène'] },
  },
  {
    prompt: 'Associez.',
    content: {
      type: 'MATCHING',
      pairs: [
        { id: 'p1', left: 'Smoke', right: 'Bloque la vue' },
        { id: 'p2', left: 'Flash', right: 'Aveugle' },
        { id: 'p3', left: 'Molotov', right: 'Interdit une zone' },
      ],
    },
  },
] as const;

describe('Academy (v0.9)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  const call = (user: User | null, method: Method, url: string, payload?: object) =>
    h.app.inject({
      method,
      url,
      headers: {
        ...(user ? { cookie: user.cookie } : {}),
        ...(method === 'GET' ? {} : CSRF),
      },
      ...(payload ? { payload } : {}),
    });

  async function setup() {
    const owner = await createUser(h, { name: 'Owner', createdAt: OLD });
    const coach = await createUser(h, { name: 'Coach', createdAt: OLD });
    const player = await createUser(h, { name: 'Player', createdAt: OLD });
    const outsider = await createUser(h, { name: 'Outsider', createdAt: OLD });
    const team = (
      await call(owner, 'POST', '/api/v1/teams', { name: 'Alpha', slug: 'alpha' })
    ).json();
    await h.db.teamMember.createMany({
      data: [
        { teamId: team.id, userId: coach.id, role: 'COACH', inGameRoles: [] },
        { teamId: team.id, userId: player.id, role: 'PLAYER', inGameRoles: [] },
      ],
    });
    return { owner, coach, player, outsider, teamId: team.id as string };
  }

  async function activateRules() {
    await h.db.economyRuleSet.create({
      data: {
        version: 1,
        status: 'ACTIVE',
        data: FIXTURE_RULES,
        dataHash: createHash('sha256').update(JSON.stringify(FIXTURE_RULES)).digest('hex'),
        sources: [],
        changes: {},
        activatedAt: new Date(),
      },
    });
  }

  async function answerAll(user: User, attemptId: string, wrongPositions: readonly number[] = []) {
    const rows = await h.db.quizAnswer.findMany({
      where: { attemptId },
      orderBy: { position: 'asc' },
    });
    let last: { attempt: { score: number; completedAt: string | null } } | null = null;
    for (const row of rows) {
      const content = questionContentSchema.parse(row.content);
      const answer = wrongPositions.includes(row.position)
        ? wrongAnswer(content)
        : correctAnswer(content);
      const response = await call(user, 'POST', `/api/v1/academy/attempts/${attemptId}/answers`, {
        position: row.position,
        answer,
      });
      expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
      expect(response.json().correct).toBe(!wrongPositions.includes(row.position));
      last = response.json();
    }
    return last;
  }

  function wrongAnswer(content: QuestionContent): AnswerContent {
    switch (content.type) {
      case 'SINGLE':
      case 'CALLOUT': {
        const other = content.choices.find((choice) => choice.id !== content.correct);
        return { type: content.type, choice: other?.id ?? 'zz' };
      }
      case 'MULTIPLE':
        return { type: 'MULTIPLE', choices: [] };
      case 'MAP_POINT':
        return { type: 'MAP_POINT', x: 0, y: 0, floor: content.floor };
      case 'MATCHING':
        return { type: 'MATCHING', pairs: [] };
      case 'NUMERIC':
        return { type: 'NUMERIC', value: content.value + 10_000 };
      case 'FREE_TEXT':
        return { type: 'FREE_TEXT', text: 'zzzzzzzzzz' };
      case 'BUY':
        return { type: 'BUY', items: [] };
    }
  }

  it('quiz d’équipe : encadrement, brouillon invisible, non-membre 404, solutions réservées', async () => {
    const { coach, player, outsider } = await setup();
    expect(
      (
        await call(player, 'POST', '/api/v1/teams/alpha/quizzes', {
          title: 'Utilitaires',
          theme: 'GRENADES',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call(outsider, 'POST', '/api/v1/teams/alpha/quizzes', {
          title: 'Utilitaires',
          theme: 'GRENADES',
        })
      ).statusCode,
    ).toBe(404);
    const created = await call(coach, 'POST', '/api/v1/teams/alpha/quizzes', {
      title: 'Utilitaires',
      theme: 'GRENADES',
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id;
    expect(created.json()).toMatchObject({
      status: 'DRAFT',
      scope: { type: 'team', slug: 'alpha' },
    });

    // Brouillon : invisible du joueur.
    expect((await call(player, 'GET', '/api/v1/teams/alpha/quizzes')).json().quizzes).toHaveLength(
      0,
    );
    expect((await call(player, 'GET', `/api/v1/quizzes/${id}`)).statusCode).toBe(404);
    expect((await call(outsider, 'GET', `/api/v1/quizzes/${id}`)).statusCode).toBe(404);

    // Publication impossible sans question ; type BUY refusé dans l'éditeur.
    expect(
      (await call(coach, 'PATCH', `/api/v1/quizzes/${id}`, { status: 'PUBLISHED' })).statusCode,
    ).toBe(409);
    const buy = await call(coach, 'PATCH', `/api/v1/quizzes/${id}`, {
      questions: [
        {
          prompt: 'Achat',
          content: {
            type: 'BUY',
            side: 'T',
            budget: 1000,
            constraint: {},
            ruleSetVersion: 1,
            rules: FIXTURE_RULES,
            example: [],
          },
        },
      ],
    });
    expect(buy.statusCode).toBe(400);
    const invalid = await call(coach, 'PATCH', `/api/v1/quizzes/${id}`, {
      questions: [
        {
          prompt: 'Mauvaise',
          content: {
            type: 'SINGLE',
            choices: [
              { id: 'a', label: 'A' },
              { id: 'b', label: 'B' },
            ],
            correct: 'c',
          },
        },
      ],
    });
    expect(invalid.statusCode).toBe(400);

    const updated = await call(coach, 'PATCH', `/api/v1/quizzes/${id}`, {
      questions: QUESTIONS,
      status: 'PUBLISHED',
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      status: 'PUBLISHED',
      questionCount: 4,
      permissions: { edit: true, results: true },
    });
    expect(updated.json().questions).toHaveLength(4);

    const asPlayer = await call(player, 'GET', `/api/v1/quizzes/${id}`);
    expect(asPlayer.statusCode).toBe(200);
    expect(asPlayer.json()).toMatchObject({
      questions: null,
      permissions: { edit: false, results: false },
    });
    expect(
      (await call(player, 'PATCH', `/api/v1/quizzes/${id}`, { title: 'Pirate' })).statusCode,
    ).toBe(403);
    expect((await call(player, 'GET', `/api/v1/quizzes/${id}/results`)).statusCode).toBe(403);

    // Tentative : vues sans solution, notation serveur, une réponse par question.
    const started = await call(player, 'POST', '/api/v1/academy/attempts', {
      mode: 'QUIZ',
      quizId: id,
    });
    expect(started.statusCode).toBe(201);
    const attempt = started.json();
    expect(attempt).toMatchObject({ mode: 'QUIZ', questionCount: 4, theme: 'GRENADES' });
    const serialized = JSON.stringify(attempt.questions);
    expect(serialized).not.toContain('correct');
    expect(serialized).not.toContain('accepted');
    expect(serialized).not.toContain('zones');
    expect(serialized).not.toContain('fumigène');
    expect(
      attempt.questions.every((question: { result: unknown }) => question.result === null),
    ).toBe(true);

    // Personne d'autre ne lit la tentative.
    expect((await call(coach, 'GET', `/api/v1/academy/attempts/${attempt.id}`)).statusCode).toBe(
      404,
    );
    expect(
      (
        await call(coach, 'POST', `/api/v1/academy/attempts/${attempt.id}/answers`, {
          position: 0,
          answer: { type: 'SINGLE', choice: 'b' },
        })
      ).statusCode,
    ).toBe(404);

    const mismatch = await call(player, 'POST', `/api/v1/academy/attempts/${attempt.id}/answers`, {
      position: 0,
      answer: { type: 'NUMERIC', value: 5 },
    });
    expect(mismatch.statusCode).toBe(400);

    const result = await answerAll(player, attempt.id, [2]);
    expect(result?.attempt).toMatchObject({ score: 3, completedAt: expect.any(String) });
    const again = await call(player, 'POST', `/api/v1/academy/attempts/${attempt.id}/answers`, {
      position: 0,
      answer: { type: 'SINGLE', choice: 'b' },
    });
    expect(again.statusCode).toBe(409);

    const detail = (await call(player, 'GET', `/api/v1/academy/attempts/${attempt.id}`)).json();
    expect(detail.questions[2].result).toMatchObject({
      correct: false,
      explanation: null,
      solution: expect.anything(),
    });

    const results = await call(coach, 'GET', `/api/v1/quizzes/${id}/results`);
    expect(results.statusCode).toBe(200);
    const playerRow = results
      .json()
      .members.find((row: { member: { name: string } }) => row.member.name === 'Player');
    expect(playerRow).toMatchObject({ attempts: 1, bestScore: 3, lastScore: 3 });

    // Révision des erreurs : la question manquée revient, la réussir la retire.
    expect((await call(player, 'GET', '/api/v1/academy/progress')).json().reviewCount).toBe(1);
    const review = await call(player, 'POST', '/api/v1/academy/attempts', { mode: 'REVIEW' });
    expect(review.statusCode).toBe(201);
    expect(review.json()).toMatchObject({ mode: 'REVIEW', questionCount: 1 });
    await answerAll(player, review.json().id);
    expect((await call(player, 'GET', '/api/v1/academy/progress')).json().reviewCount).toBe(0);
    expect(
      (await call(player, 'POST', '/api/v1/academy/attempts', { mode: 'REVIEW' })).statusCode,
    ).toBe(409);

    // Progression : effectifs et moyenne par thème.
    const progress = (await call(player, 'GET', '/api/v1/academy/progress')).json();
    expect(
      progress.themes.find((theme: { theme: string }) => theme.theme === 'GRENADES'),
    ).toMatchObject({
      attempts: 1,
      questions: 4,
      averagePercent: 75,
    });

    // Suppression : l'historique reste.
    expect((await call(coach, 'DELETE', `/api/v1/quizzes/${id}`)).statusCode).toBe(204);
    const history = (await call(player, 'GET', '/api/v1/academy/attempts')).json();
    expect(history.total).toBe(2);
    expect(history.attempts.find((row: { mode: string }) => row.mode === 'QUIZ')).toMatchObject({
      quizId: null,
    });
    const actions = (
      await h.db.auditLog.findMany({ where: { action: { startsWith: 'academy.' } } })
    )
      .map((entry) => entry.action)
      .sort();
    expect(actions).toEqual(['academy.quiz.create', 'academy.quiz.delete', 'academy.quiz.publish']);
  });

  it('quiz personnel : propriétaire seul, stratégie du même espace uniquement', async () => {
    const { player, outsider } = await setup();
    const quiz = (
      await call(player, 'POST', '/api/v1/users/me/quizzes', {
        title: 'Mes callouts',
        theme: 'CALLOUTS',
      })
    ).json();
    expect((await call(outsider, 'GET', `/api/v1/quizzes/${quiz.id}`)).statusCode).toBe(404);
    const foreign = (
      await call(outsider, 'POST', '/api/v1/users/me/strategies', {
        title: 'Autre',
        mapSlug: FICTIONAL,
        side: 'T',
      })
    ).json();
    const own = (
      await call(player, 'POST', '/api/v1/users/me/strategies', {
        title: 'Exec',
        mapSlug: FICTIONAL,
        side: 'T',
      })
    ).json();
    const question = (strategyId: string) => ({
      questions: [{ ...QUESTIONS[0], strategyId }],
    });
    expect(
      (await call(player, 'PATCH', `/api/v1/quizzes/${quiz.id}`, question(foreign.id))).statusCode,
    ).toBe(400);
    const linked = await call(player, 'PATCH', `/api/v1/quizzes/${quiz.id}`, question(own.id));
    expect(linked.statusCode).toBe(200);
    expect(linked.json().questions[0].strategy).toEqual({ id: own.id, title: 'Exec' });
    expect((await call(player, 'GET', '/api/v1/users/me/quizzes')).json().quizzes).toHaveLength(1);
    expect((await call(outsider, 'GET', '/api/v1/users/me/quizzes')).json().quizzes).toHaveLength(
      0,
    );
  });

  it('exercices générés : données réelles uniquement, disponibilité, notation (économie, callouts, lineups)', async () => {
    const { player } = await setup();
    // Sans référentiel actif : indisponible.
    const overview = (await call(player, 'GET', '/api/v1/academy/overview')).json();
    expect(overview.generators.ruleSetVersion).toBeNull();
    expect(overview.generators.maps).toEqual([
      expect.objectContaining({ slug: FICTIONAL, available: true }),
    ]);
    const noRules = await call(player, 'POST', '/api/v1/academy/attempts', {
      mode: 'GENERATED',
      generator: { kind: 'economy' },
    });
    expect(noRules.statusCode).toBe(409);
    expect(noRules.json().error.details).toEqual({ reason: 'no-ruleset' });

    await activateRules();
    for (const kind of ['economy', 'equipment', 'rules'] as const) {
      for (const difficulty of ['EASY', 'HARD'] as const) {
        const started = await call(player, 'POST', '/api/v1/academy/attempts', {
          mode: 'GENERATED',
          generator: { kind },
          difficulty,
          count: 8,
        });
        expect(started.statusCode, JSON.stringify(started.json())).toBe(201);
        expect(started.json().questionCount).toBeGreaterThanOrEqual(5);
        const result = await answerAll(player, started.json().id);
        expect(result?.attempt.completedAt).not.toBeNull();
      }
    }

    // Achat sous contrainte : le moteur économique valide l'inventaire.
    const buyRows = await h.db.quizAnswer.findMany({ where: { type: 'BUY' } });
    expect(buyRows.length).toBeGreaterThan(0);

    const callouts = await call(player, 'POST', '/api/v1/academy/attempts', {
      mode: 'GENERATED',
      generator: { kind: 'callouts', mapSlug: FICTIONAL },
      count: 6,
    });
    expect(callouts.statusCode).toBe(201);
    expect(callouts.json()).toMatchObject({ theme: 'CALLOUTS', questionCount: 6 });
    await answerAll(player, callouts.json().id, [0]);
    expect(
      (
        await call(player, 'POST', '/api/v1/academy/attempts', {
          mode: 'GENERATED',
          generator: { kind: 'callouts', mapSlug: 'de_unknown' },
        })
      ).statusCode,
    ).toBe(409);

    // Lineups : au moins trois dans l'espace.
    const lineups = {
      mode: 'GENERATED',
      generator: { kind: 'lineups', scope: { kind: 'personal' } },
    };
    expect((await call(player, 'POST', '/api/v1/academy/attempts', lineups)).statusCode).toBe(409);
    for (const index of [1, 2, 3]) {
      await call(player, 'POST', '/api/v1/users/me/lineups', {
        title: `Smoke ${index}`,
        mapSlug: FICTIONAL,
        side: 'T',
        grenade: 'SMOKE',
        throw: { x: 100 * index, y: 900 },
        landing: { x: 120 * index, y: 300 },
      });
    }
    const lineupAttempt = await call(player, 'POST', '/api/v1/academy/attempts', {
      ...lineups,
      count: 5,
    });
    expect(lineupAttempt.statusCode).toBe(201);
    await answerAll(player, lineupAttempt.json().id);
    // Équipe dont on n'est pas membre : 404.
    expect(
      (
        await call(player, 'POST', '/api/v1/academy/attempts', {
          mode: 'GENERATED',
          generator: { kind: 'lineups', scope: { kind: 'team', slug: 'nope' } },
        })
      ).statusCode,
    ).toBe(404);

    const progress = (await call(player, 'GET', '/api/v1/academy/progress')).json();
    expect(
      progress.themes.find((theme: { theme: string }) => theme.theme === 'ECONOMY').attempts,
    ).toBe(2);
    expect(progress.reviewCount).toBe(1);
  });

  it('RGPD : export et suppression des quiz et tentatives', async () => {
    const { player } = await setup();
    const quiz = (
      await call(player, 'POST', '/api/v1/users/me/quizzes', { title: 'Perso', theme: 'OTHER' })
    ).json();
    await call(player, 'PATCH', `/api/v1/quizzes/${quiz.id}`, { questions: [QUESTIONS[0]] });
    const attempt = (
      await call(player, 'POST', '/api/v1/academy/attempts', { mode: 'QUIZ', quizId: quiz.id })
    ).json();
    await answerAll(player, attempt.id);
    const exported = (await call(player, 'GET', '/api/v1/users/me/export')).json();
    expect(exported.user.personalQuizzes).toEqual([expect.objectContaining({ title: 'Perso' })]);
    expect(exported.user.quizAttempts).toEqual([
      expect.objectContaining({ score: 1, answers: [expect.objectContaining({ correct: true })] }),
    ]);
    await call(player, 'DELETE', '/api/v1/users/me', { confirmation: 'DELETE' });
    expect(await h.db.quiz.count()).toBe(0);
    expect(await h.db.quizAttempt.count()).toBe(0);
  });
});
