import { createHash } from 'node:crypto';
import { test } from '@playwright/test';
import { DOCUMENTED_KEYS, createScenarioDocument, diffRules } from '@pika-tactics/economy-engine';
import { CS2_BUILD_27459479, FIXTURE_RULES } from '@pika-tactics/economy-engine/fixture';
import { initialMatchVeto } from '@pika-tactics/validation';
import { fictiveGameId } from '../fixtures/leetify-fictive';
import { closeE2eDatabase, e2eDatabase, seedSession } from './support/sessions';

/**
 * Captures de revue visuelle (non bloquantes, exécutées seulement avec
 * E2E_VISUAL=1) : pages principales en desktop, tablette et mobile.
 */
test.skip(!process.env.E2E_VISUAL, 'E2E_VISUAL=1 pour générer les captures');

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

const OWNER = { steamId64: '76561198900000011', name: 'Visual Owner', role: 'ADMIN' as const };
const MATE = { steamId64: '76561198900000012', name: 'Visual Mate' };
const GUEST = { steamId64: '76561198900000013', name: 'Visual Guest' };

test('captures des pages principales', async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(240_000);
  const db = e2eDatabase();
  await db.team.deleteMany({ where: { slug: 'e2e-visual' } });
  const owner = await seedSession(OWNER);
  const mate = await seedSession(MATE);
  const guest = await seedSession({ ...GUEST, createdAt: new Date(Date.now() - 7 * 86_400_000) });
  const team = await db.team.create({
    include: { members: true },
    data: {
      slug: 'e2e-visual',
      name: 'Visual Five',
      tag: 'VIS',
      description: 'Équipe de démonstration pour les captures.',
      members: {
        create: [
          { userId: owner.userId, role: 'OWNER', inGameRoles: ['IGL'] },
          { userId: mate.userId, role: 'PLAYER', inGameRoles: ['AWPER', 'ANCHOR'] },
        ],
      },
    },
  });
  // v0.5 : lineup personnelle sur la carte fictive, liée à une grenade de la stratégie.
  await db.lineup.deleteMany({ where: { ownerId: owner.userId } });
  const lineup = await db.lineup.create({
    data: {
      ownerId: owner.userId,
      authorId: owner.userId,
      updatedById: owner.userId,
      title: 'Smoke CT depuis le spawn T',
      description: 'Coupe la rotation CT pendant l’exec B.',
      mapSlug: 'dev-training-grounds',
      mapVersion: 1,
      side: 'T',
      grenade: 'SMOKE',
      status: 'PUBLISHED',
      difficulty: 'MEDIUM',
      movement: 'JUMP',
      click: 'LEFT',
      throwX: 500,
      throwY: 860,
      landX: 300,
      landY: 420,
      throwSpot: 'Coin de la caisse, spawn T',
      aim: 'Réticule sur le coin gauche de l’antenne',
      instructions: 'Jump throw avec la touche liée.\nLancer au top départ de l’exec.',
      tags: ['exec', 'fenêtre'],
      verification: 'VERIFIED',
      verifiedAt: new Date(),
      verifiedById: owner.userId,
    },
  });
  // Stratégie de démonstration sur la carte fictive (aucune donnée de carte réelle).
  await db.strategy.deleteMany({ where: { ownerId: owner.userId } });
  const strategy = await db.strategy.create({
    data: {
      ownerId: owner.userId,
      authorId: owner.userId,
      title: 'Exec B — démonstration',
      mapSlug: 'dev-training-grounds',
      side: 'T',
      tags: ['exec'],
      document: {
        schemaVersion: 2,
        layers: [{ id: 'players', name: 'Joueurs', visible: true, locked: false }],
        elements: [
          ...[1, 2, 3, 4, 5].map((n) => ({
            id: `p${n}`,
            layerId: 'players',
            type: 'player',
            side: 'T',
            label: String(n),
            x: 440 + n * 25,
            y: 850,
            rotation: null,
          })),
          {
            id: 'g1',
            layerId: 'players',
            type: 'grenade',
            kind: 'smoke',
            x: 300,
            y: 420,
            from: { x: 500, y: 860 },
            lineupId: lineup.id,
          },
        ],
        phases: [
          { id: 'setup', name: 'Setup', duration: 2000, notes: 'Default lent.', keyframes: {} },
          {
            id: 'exec',
            name: 'Exec B',
            duration: 2500,
            notes: 'Smoke CT, flash par-dessus.',
            keyframes: Object.fromEntries(
              [1, 2, 3, 4, 5].map((n) => [`p${n}`, { x: 300 + n * 30, y: 500, rotation: 270 }]),
            ),
          },
          { id: 'post', name: 'Post-plant', duration: 2000, notes: '', keyframes: {} },
        ],
        branches: [
          {
            id: 'rotate',
            name: 'Rotation A',
            fromPhaseId: 'setup',
            phases: [
              {
                id: 'rotate-1',
                name: 'Rotation A',
                duration: 2500,
                notes: 'Fake B, rotation par le mid.\nPlant par défaut.',
                keyframes: Object.fromEntries(
                  [1, 2, 3, 4, 5].map((n) => [`p${n}`, { x: 620 + n * 25, y: 300 }]),
                ),
              },
            ],
          },
        ],
      },
    },
  });
  const strategyId = strategy.id;
  // v0.4 : roster et playbook personnel contenant la stratégie de démonstration.
  await db.roster.create({
    data: {
      teamId: team.id,
      name: 'Main',
      description: 'Lineup des matchs officiels.',
      members: {
        create: team.members.map((member, position) => ({
          memberId: member.id,
          slot: member.role === 'OWNER' ? 'STAFF' : 'STARTER',
          position,
        })),
      },
    },
  });
  await db.playbook.deleteMany({ where: { ownerId: owner.userId } });
  const playbook = await db.playbook.create({
    data: {
      ownerId: owner.userId,
      createdById: owner.userId,
      name: 'Match vs Bravo',
      description: 'Ordre prévu pour le BO1 de samedi.',
      items: { create: { strategyId, position: 0, note: 'Round 2 après pistol gagné' } },
      lineups: { create: { lineupId: lineup.id, position: 0, note: 'À revoir avant le match' } },
    },
  });
  // v0.6 : référentiel actif (fixture du build 27459479 si aucun) et scénario d'achat.
  let ruleSet = await db.economyRuleSet.findFirst({ where: { status: 'ACTIVE' } });
  let seededRuleSet = false;
  if (!ruleSet) {
    const rules = structuredClone(FIXTURE_RULES);
    for (const key of DOCUMENTED_KEYS) {
      rules.documented[key] = { status: 'confirmed', source: 'Fixture visuelle (non vérifiée)' };
    }
    const latest = await db.economyRuleSet.findFirst({ orderBy: { version: 'desc' } });
    ruleSet = await db.economyRuleSet.create({
      data: {
        version: (latest?.version ?? 0) + 1,
        status: 'ACTIVE',
        gameBuild: CS2_BUILD_27459479.gameBuild,
        manifestId: '9000000000000000070',
        extractedAt: new Date(`${CS2_BUILD_27459479.extractedAt}T00:00:00Z`),
        data: rules,
        dataHash: createHash('sha256').update(JSON.stringify(rules)).digest('hex'),
        sources: { files: [], skipped: [] },
        changes: diffRules(null, rules),
        activatedAt: new Date(),
      },
    });
    seededRuleSet = true;
  }
  await db.economyScenario.deleteMany({ where: { ownerId: owner.userId } });
  const document = createScenarioDocument(
    FIXTURE_RULES,
    'T',
    ['Visual Owner', 'Mate', 'Entry', 'Lurk', 'Support'],
    'Proposition A',
  );
  document.round = 4;
  document.lossCounter = 2;
  document.players = document.players.map((player, index) => ({
    ...player,
    money: [4200, 3100, 2650, 5400, 1900][index] ?? 0,
    role: index === 0 ? 'IGL' : null,
    priorities: ['weapon_ak47', 'item_assaultsuit', 'weapon_smokegrenade', 'weapon_flashbang'],
  }));
  const firstProposal = document.proposals[0];
  if (firstProposal) {
    firstProposal.purchases = [
      { playerId: 'p1', item: 'weapon_ak47' },
      { playerId: 'p1', item: 'item_assaultsuit' },
      { playerId: 'p4', item: 'weapon_ak47', forPlayerId: 'p5' },
      { playerId: 'p2', item: 'weapon_galilar' },
      { playerId: 'p3', item: 'weapon_awp' },
    ];
  }
  document.proposals.push({ id: 'b', name: 'Proposition B', purchases: [] });
  document.opponent = {
    ...document.opponent,
    enabled: true,
    fromHalfStart: true,
    firstRound: 1,
    observations: [
      { won: true, reason: 'elimination', bombPlanted: false, kills: 5, survivors: 3, buy: 'full' },
      { won: false, reason: 'bomb', bombPlanted: true, kills: 2, survivors: 0, buy: 'full' },
      {
        won: false,
        reason: 'elimination',
        bombPlanted: false,
        kills: 1,
        survivors: 0,
        buy: 'unknown',
      },
    ],
  };
  const scenario = await db.economyScenario.create({
    data: {
      ownerId: owner.userId,
      authorId: owner.userId,
      updatedById: owner.userId,
      ruleSetId: ruleSet.id,
      strategyId,
      title: 'Round 4 après pistol perdu',
      description: 'Force ou save ? Comparaison avant le BO1.',
      document,
    },
  });
  // v0.7 : le coéquipier partage ses statistiques (Leetify simulé, données fictives).
  await db.userPreference.updateMany({
    where: { userId: mate.userId },
    data: { shareLeetifyWithTeams: true },
  });
  // v0.8 : séance à venir (plan, convocation), séance passée évaluée, match BO3, objectifs.
  const [ownerMember, mateMember] = [
    team.members.find((member) => member.userId === owner.userId),
    team.members.find((member) => member.userId === mate.userId),
  ];
  if (!ownerMember || !mateMember) throw new Error('membres attendus');
  const day = 86_400_000;
  const at = (days: number, hour: number) => {
    const date = new Date(Date.now() + days * day);
    date.setUTCHours(hour, 0, 0, 0);
    return date;
  };
  const exercise = await db.trainingExercise.create({
    data: {
      teamId: team.id,
      title: 'Retakes B à 3 contre 2',
      category: 'RETAKE',
      durationMinutes: 20,
      mapSlug: 'dev-training-grounds',
      description: 'Bombe posée, 30 secondes, rotations depuis le mid.',
      createdById: owner.userId,
    },
  });
  const usableMaps = await db.gameMap.findMany({
    where: { active: true, backgroundKey: { not: null }, slug: { startsWith: 'de_' } },
    select: { slug: true },
    orderBy: { slug: 'asc' },
    take: 7,
  });
  const pool =
    usableMaps.length >= 3 ? usableMaps.map((map) => map.slug) : ['dev-training-grounds'];
  const match = await db.match.create({
    data: {
      teamId: team.id,
      opponentName: 'Northern Lights',
      opponentTag: 'NRL',
      competition: 'Ligue amateur (exemple)',
      scheduledAt: at(5, 19),
      format: pool.length >= 3 ? 'BO3' : 'BO1',
      veto: initialMatchVeto(pool.length >= 3 ? 'BO3' : 'BO1', pool),
      notes: 'Jouer lentement les premiers rounds, ils forcent souvent le round 2.',
      createdById: owner.userId,
      participants: {
        create: [
          { memberId: ownerMember.id, availability: 'AVAILABLE', responsibility: 'IGL, appels B' },
          { memberId: mateMember.id, availability: 'MAYBE', responsibility: 'AWP' },
        ],
      },
    },
  });
  const upcomingSession = await db.trainingSession.create({
    data: {
      teamId: team.id,
      kind: 'PRACTICE',
      title: 'Exec B et retakes',
      startsAt: at(2, 18),
      durationMinutes: 120,
      location: 'Serveur de l’équipe',
      goals: 'Timings de l’exec B, communication en retake.',
      matchId: match.id,
      createdById: owner.userId,
      items: {
        create: [
          { position: 0, kind: 'FREE', title: 'Échauffement', durationMinutes: 15 },
          { position: 1, kind: 'STRATEGY', title: strategy.title, strategyId, durationMinutes: 40 },
          {
            position: 2,
            kind: 'LINEUP',
            title: lineup.title,
            lineupId: lineup.id,
            durationMinutes: 10,
          },
          {
            position: 3,
            kind: 'EXERCISE',
            title: exercise.title,
            exerciseId: exercise.id,
            durationMinutes: 20,
          },
        ],
      },
      participants: {
        create: [
          { memberId: ownerMember.id, availability: 'AVAILABLE', respondedAt: new Date() },
          { memberId: mateMember.id, availability: 'UNKNOWN' },
        ],
      },
      checklist: {
        create: [
          { position: 0, label: 'Réserver le serveur', doneAt: new Date(), doneById: owner.userId },
          { position: 1, label: 'Partager les configs' },
        ],
      },
    },
  });
  await db.trainingSession.create({
    data: {
      teamId: team.id,
      kind: 'SCRIM',
      title: 'Scrim contre Northern Lights B',
      opponent: 'Northern Lights B',
      startsAt: at(-6, 19),
      durationMinutes: 90,
      status: 'DONE',
      report: 'Exec B propre, retakes trop lentes côté A.',
      reportedAt: new Date(),
      createdById: owner.userId,
      items: {
        create: [
          {
            position: 0,
            kind: 'STRATEGY',
            title: strategy.title,
            strategyId,
            status: 'DONE',
            rating: 4,
            ratingNote: 'Timings tenus.',
          },
        ],
      },
      participants: {
        create: [
          { memberId: ownerMember.id, availability: 'AVAILABLE', attendance: 'PRESENT', rating: 4 },
          { memberId: mateMember.id, availability: 'AVAILABLE', attendance: 'LATE', rating: 3 },
        ],
      },
    },
  });
  await db.teamObjective.create({
    data: {
      teamId: team.id,
      title: 'Gagner 60 % des retakes à l’entraînement',
      measure: 'NUMERIC',
      unit: '%',
      baseline: 35,
      target: 60,
      dueDate: at(30, 0),
      createdById: owner.userId,
      checkpoints: {
        create: [
          { value: 42, recordedOn: at(-14, 0), recordedById: owner.userId },
          { value: 48, recordedOn: at(-6, 0), recordedById: owner.userId },
        ],
      },
    },
  });
  await db.teamObjective.create({
    data: {
      teamId: team.id,
      memberId: mateMember.id,
      title: 'Lineups de smoke B maîtrisées',
      measure: 'CHECK',
      createdById: owner.userId,
    },
  });
  // v0.9 : publication communautaire, note et commentaire d'un autre compte,
  // signalement (file de modération), quiz personnel et exercice généré.
  const api = async (
    token: string,
    method: 'POST' | 'PUT' | 'PATCH',
    path: string,
    data: object,
  ) => {
    const context = await browser.newContext();
    await context.addCookies([
      {
        name: 'pika_session',
        value: token,
        domain: new URL(baseURL!).hostname,
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const response = await context.request.fetch(path, {
      method,
      headers: { 'x-pika-csrf': '1' },
      data,
    });
    const body = (await response.json()) as Record<string, unknown>;
    await context.close();
    if (!response.ok()) throw new Error(`${method} ${path} : ${response.status()}`);
    return body;
  };
  await db.communityReport.deleteMany({ where: { reporterId: guest.userId } });
  await db.communityComment.deleteMany({ where: { authorId: guest.userId } });
  await db.quiz.deleteMany({ where: { ownerId: owner.userId } });
  const published = await api(owner.token, 'POST', '/api/v1/community/publications', {
    kind: 'STRATEGY',
    sourceId: strategyId,
    visibility: 'PUBLIC',
    summary: 'Exec B rapide après fumigènes croisés, variante rotation A.',
    language: 'fr',
    confirm: true,
  });
  const publicationId = (published.publication as { id: string }).id;
  await api(guest.token, 'PUT', `/api/v1/community/publications/${publicationId}/rating`, {
    value: 5,
  });
  await api(guest.token, 'POST', `/api/v1/community/publications/${publicationId}/comments`, {
    body: 'Timings très propres, je la teste ce soir en scrim.',
  });
  await api(guest.token, 'POST', '/api/v1/community/reports', {
    target: { type: 'PUBLICATION', id: publicationId },
    reason: 'OTHER',
    details: 'Signalement de démonstration pour la revue visuelle.',
  });
  const quiz = await api(owner.token, 'POST', '/api/v1/users/me/quizzes', {
    title: 'Économie : les bases',
    theme: 'ECONOMY',
    difficulty: 'EASY',
  });
  await api(owner.token, 'PATCH', `/api/v1/quizzes/${quiz.id as string}`, {
    status: 'PUBLISHED',
    questions: [
      {
        prompt: 'Que faire après un pistol perdu sans argent ?',
        explanation: 'Un éco prépare un achat complet au round suivant.',
        content: {
          type: 'SINGLE',
          choices: [
            { id: 'a', label: 'Un éco' },
            { id: 'b', label: 'Un force-buy complet' },
          ],
          correct: 'a',
        },
      },
      {
        prompt: 'Combien de callouts compte la carte fictive ?',
        content: { type: 'NUMERIC', value: 11, tolerance: 0, unit: null },
      },
    ],
  });
  const attempt = await api(owner.token, 'POST', '/api/v1/academy/attempts', {
    mode: 'GENERATED',
    generator: { kind: 'callouts', mapSlug: 'dev-training-grounds' },
    difficulty: 'MEDIUM',
    count: 5,
  });
  await api(owner.token, 'POST', '/api/v1/academy/attempts', { mode: 'QUIZ', quizId: quiz.id });

  const url = new URL(baseURL!);
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({ viewport, locale: 'fr-FR' });
    const page = await context.newPage();
    for (const path of ['/fr', '/fr/login?error=state', '/en/privacy']) {
      await page.goto(path);
      await page.screenshot({
        path: testInfo.outputPath(`${viewport.name}${path.replace(/[/?=]/g, '_')}.png`),
        fullPage: true,
      });
    }
    await context.addCookies([
      {
        name: 'pika_session',
        value: owner.token,
        domain: url.hostname,
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    for (const path of [
      '/fr/dashboard',
      '/fr/teams',
      '/fr/teams/e2e-visual',
      '/fr/settings',
      '/fr/admin',
      '/fr/admin/users',
      '/fr/admin/maps',
      '/fr/board',
      '/fr/playbook',
      `/fr/playbook/${playbook.id}`,
      '/fr/utility',
      `/fr/utility/${lineup.id}`,
      '/fr/utility/new',
      `/fr/board/${strategyId}`,
      '/fr/economy',
      `/fr/economy/${scenario.id}`,
      '/fr/admin/economy',
      `/fr/admin/economy/${ruleSet.id}`,
      '/fr/analytics',
      '/fr/analytics/players/me/matches',
      `/fr/analytics/players/me/matches/${fictiveGameId(1)}`,
      `/fr/analytics/players/${mate.userId}`,
      '/fr/teams/e2e-visual/analytics',
      '/fr/admin/leetify',
      '/fr/training',
      `/fr/training/sessions/${upcomingSession.id}`,
      '/fr/training/new?team=e2e-visual',
      '/fr/training/objectives',
      '/fr/training/exercises',
      '/fr/training/progress?team=e2e-visual',
      '/fr/matches',
      `/fr/matches/${match.id}`,
      `/fr/matches/${match.id}?tab=veto`,
      `/fr/matches/${match.id}?tab=prep`,
      `/fr/matches/${match.id}?tab=result`,
      '/en/analytics',
      '/en/dashboard',
      '/en/training',
      '/fr/community',
      `/fr/community/p/${publicationId}`,
      '/fr/community/mine',
      `/fr/community/authors/${owner.userId}`,
      '/fr/academy',
      `/fr/academy/quizzes/${quiz.id as string}`,
      `/fr/academy/attempts/${attempt.id as string}`,
      '/fr/academy/history',
      '/fr/admin/moderation',
      '/en/community',
      '/en/academy',
    ]) {
      await page.goto(path);
      // Le canvas (Konva) est chargé après la page : attendre son rendu.
      if (path.startsWith('/fr/board/') || path.startsWith('/fr/community/p/'))
        await page.locator('canvas').first().waitFor();
      await page.screenshot({
        path: testInfo.outputPath(`${viewport.name}${path.replace(/[/?=]/g, '_')}.png`),
        fullPage: true,
      });
    }
    // Timeline : phase 2 (positions des images clés), joueur sélectionné.
    await page.goto(`/fr/board/${strategyId}`);
    await page.locator('canvas').first().waitFor();
    await page.getByRole('list', { name: 'Phases' }).getByRole('button', { name: /^2 / }).click();
    await page.getByRole('button', { name: /^Joueur\s*T 1/ }).click();
    await page.screenshot({
      path: testInfo.outputPath(`${viewport.name}_board_phase2.png`),
      fullPage: true,
    });
    // v0.3 : multi-sélection (alignement), ligne de variante, Briefing.
    await page.keyboard.press('Control+a');
    await page.screenshot({
      path: testInfo.outputPath(`${viewport.name}_board_arrange.png`),
      fullPage: true,
    });
    await page.keyboard.press('Escape');
    await page.getByLabel('Ligne').first().selectOption({ label: 'Rotation A' });
    await page.screenshot({
      path: testInfo.outputPath(`${viewport.name}_board_branch.png`),
      fullPage: true,
    });
    await page.goto(`/fr/briefing/${strategyId}`);
    await page.locator('canvas').first().waitFor();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(3000);
    await page.screenshot({ path: testInfo.outputPath(`${viewport.name}_briefing.png`) });
    // Invitation : lien créé par le propriétaire, ouvert par un autre compte.
    const created = await context.request.post('/api/v1/teams/e2e-visual/invitations', {
      headers: { 'x-pika-csrf': '1' },
      data: {},
    });
    const { token } = (await created.json()) as { token: string };
    const guestContext = await browser.newContext({ viewport, locale: 'fr-FR' });
    await guestContext.addCookies([
      {
        name: 'pika_session',
        value: guest.token,
        domain: url.hostname,
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const guestPage = await guestContext.newPage();
    await guestPage.goto(`/fr/invite#${token}`);
    await guestPage.getByRole('button', { name: 'Rejoindre l’équipe' }).waitFor();
    await guestPage.screenshot({ path: testInfo.outputPath(`${viewport.name}_invite.png`) });
    await guestContext.close();
    if (viewport.name === 'mobile') {
      await page.goto('/fr/dashboard');
      await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
      await page
        .locator('#app-sidebar')
        .evaluate((element) =>
          Promise.all(element.getAnimations().map((animation) => animation.finished)),
        );
      await page.screenshot({ path: testInfo.outputPath('mobile_menu.png') });
    }
    await context.close();
  }
  await db.economyScenario.delete({ where: { id: scenario.id } });
  if (seededRuleSet) await db.economyRuleSet.delete({ where: { id: ruleSet.id } });
  await closeE2eDatabase();
});
