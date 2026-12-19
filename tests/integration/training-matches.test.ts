import type { TeamRole } from '@pika-tactics/database';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FICTIVE_MAP, fictiveGameId, fictiveMatches } from '../fixtures/leetify-fictive';
import { CSRF, createHarness, createUser, resetData, type Harness } from './harness';

type User = Awaited<ReturnType<typeof createUser>>;

/** Cartes fictives des tests (noms explicites), utilisables par le veto. */
const POOL = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((letter) => `de_fictive_${letter}`);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('Training & Match Center (v0.8)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  const call = (
    user: User,
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    payload?: object,
  ) =>
    h.app.inject({
      method,
      url,
      headers: method === 'GET' ? { cookie: user.cookie } : { cookie: user.cookie, ...CSRF },
      ...(payload ? { payload } : {}),
    });

  async function team(members: { user: User; role: TeamRole }[], slug = 'alpha') {
    const created = await h.db.team.create({
      data: {
        slug,
        name: `Équipe ${slug}`,
        members: {
          create: members.map(({ user, role }) => ({ userId: user.id, role, inGameRoles: [] })),
        },
      },
      include: { members: true },
    });
    const memberOf = (user: User) => {
      const member = created.members.find((entry) => entry.userId === user.id);
      if (!member) throw new Error('membre absent');
      return member.id;
    };
    return { ...created, memberOf };
  }

  async function squad() {
    const owner = await createUser(h, { name: 'Propriétaire' });
    const coach = await createUser(h, { name: 'Coach' });
    const player = await createUser(h, { name: 'Joueur' });
    const other = await createUser(h, { name: 'Autre joueur' });
    const outsider = await createUser(h, { name: 'Extérieur' });
    const alpha = await team([
      { user: owner, role: 'OWNER' },
      { user: coach, role: 'COACH' },
      { user: player, role: 'PLAYER' },
      { user: other, role: 'PLAYER' },
    ]);
    const beta = await team([{ user: outsider, role: 'OWNER' }], 'beta');
    return { owner, coach, player, other, outsider, alpha, beta };
  }

  async function fictiveMaps(activeDuty = true) {
    for (const slug of POOL) {
      await h.db.gameMap.create({
        data: {
          slug,
          name: `Carte fictive ${slug.slice(-1).toUpperCase()}`,
          active: true,
          activeDuty,
          backgroundKey: 'fictive.png',
          callouts: [],
        },
      });
    }
  }

  async function strategy(teamId: string, title: string, status: 'DRAFT' | 'PUBLISHED') {
    return h.db.strategy.create({
      data: {
        teamId,
        mapSlug: FICTIVE_MAP,
        side: 'T',
        status,
        title,
        tags: [],
        document: {},
      },
    });
  }

  async function session(user: User, payload: object = {}) {
    const response = await call(user, 'POST', '/api/v1/teams/alpha/training-sessions', {
      title: 'Exécutions B',
      startsAt: '2026-12-21T19:00:00.000Z',
      ...payload,
    });
    expect(response.statusCode).toBe(201);
    return response.json().id as string;
  }

  describe('séances', () => {
    it('création réservée à l’encadrement, convocation de toute l’équipe, 404 hors équipe', async () => {
      const { coach, player, outsider } = await squad();
      const refused = await call(player, 'POST', '/api/v1/teams/alpha/training-sessions', {
        title: 'Séance',
        startsAt: '2026-12-21T19:00:00Z',
      });
      expect(refused.statusCode).toBe(403);
      const id = await session(coach, { kind: 'SCRIM', opponent: 'Adversaire fictif' });
      const detail = (await call(player, 'GET', `/api/v1/training-sessions/${id}`)).json();
      expect(detail).toMatchObject({
        kind: 'SCRIM',
        opponent: 'Adversaire fictif',
        status: 'PLANNED',
        canManage: false,
        availability: { participants: 4, available: 0 },
        myAvailability: 'UNKNOWN',
        endsAt: '2026-12-21T21:00:00.000Z',
      });
      expect((await call(outsider, 'GET', `/api/v1/training-sessions/${id}`)).statusCode).toBe(404);
      expect(
        (await call(outsider, 'GET', '/api/v1/teams/alpha/training-sessions')).statusCode,
      ).toBe(404);
      expect(
        (await call(outsider, 'PATCH', `/api/v1/training-sessions/${id}`, { title: 'Pris' }))
          .statusCode,
      ).toBe(404);
      const audit = await h.db.auditLog.findFirst({ where: { action: 'training.session.create' } });
      expect(audit?.targetId).toBe(id);
    });

    it('convocation par roster et membres d’une autre équipe refusés', async () => {
      const { owner, coach, player, outsider, alpha, beta } = await squad();
      const roster = await h.db.roster.create({
        data: {
          teamId: alpha.id,
          name: 'Titulaires',
          members: { create: [{ memberId: alpha.memberOf(player) }] },
        },
      });
      const id = await session(coach, { rosterId: roster.id });
      const detail = (await call(owner, 'GET', `/api/v1/training-sessions/${id}`)).json();
      expect(
        detail.participants.map((entry: { member: { id: string } }) => entry.member.id),
      ).toEqual([alpha.memberOf(player)]);
      const foreign = await call(coach, 'POST', '/api/v1/teams/alpha/training-sessions', {
        title: 'Séance',
        startsAt: '2026-12-21T19:00:00Z',
        participantIds: [beta.memberOf(outsider)],
      });
      expect(foreign.statusCode).toBe(400);
      const replaced = await call(coach, 'PUT', `/api/v1/training-sessions/${id}/participants`, {
        memberIds: [alpha.memberOf(player), alpha.memberOf(coach)],
      });
      expect(replaced.statusCode).toBe(204);
      expect(await h.db.trainingParticipant.count({ where: { sessionId: id } })).toBe(2);
    });

    it('disponibilité : réponse du participant, refus si non convoqué, agenda', async () => {
      const { coach, player, other, alpha } = await squad();
      const id = await session(coach, { participantIds: [alpha.memberOf(player)] });
      const answered = await call(player, 'PUT', `/api/v1/training-sessions/${id}/availability`, {
        availability: 'AVAILABLE',
        note: 'Après 20 h',
      });
      expect(answered.statusCode).toBe(204);
      expect(
        (
          await call(other, 'PUT', `/api/v1/training-sessions/${id}/availability`, {
            availability: 'AVAILABLE',
          })
        ).statusCode,
      ).toBe(403);
      const list = (await call(player, 'GET', '/api/v1/teams/alpha/training-sessions')).json();
      expect(list.sessions[0]).toMatchObject({
        myAvailability: 'AVAILABLE',
        availability: { participants: 1, available: 1 },
      });
      const agenda = await call(
        player,
        'GET',
        '/api/v1/users/me/agenda?from=2026-12-01T00:00:00Z&to=2027-01-01T00:00:00Z',
      );
      expect(agenda.json().events).toEqual([
        expect.objectContaining({ type: 'TRAINING', id, myAvailability: 'AVAILABLE' }),
      ]);
      const tooLong = await call(
        player,
        'GET',
        '/api/v1/users/me/agenda?from=2026-01-01T00:00:00Z&to=2026-12-31T00:00:00Z',
      );
      expect(tooLong.statusCode).toBe(400);
    });

    it('plan : ressources de l’équipe uniquement, playbook, ordre, évaluation, titre conservé', async () => {
      const { coach, player, alpha, beta } = await squad();
      const id = await session(coach);
      const published = await strategy(alpha.id, 'Exécution B', 'PUBLISHED');
      const draft = await strategy(alpha.id, 'Brouillon secret', 'DRAFT');
      const foreign = await strategy(beta.id, 'Stratégie adverse', 'PUBLISHED');
      const add = (payload: object) =>
        call(coach, 'POST', `/api/v1/training-sessions/${id}/items`, payload);
      expect((await add({ kind: 'STRATEGY', refId: foreign.id })).statusCode).toBe(400);
      expect(
        (
          await call(player, 'POST', `/api/v1/training-sessions/${id}/items`, {
            kind: 'FREE',
            title: 'Échauffement',
          })
        ).statusCode,
      ).toBe(403);
      const first = (await add({ kind: 'FREE', title: 'Échauffement', durationMinutes: 15 })).json()
        .id;
      const second = (await add({ kind: 'STRATEGY', refId: published.id })).json().id;
      await add({ kind: 'STRATEGY', refId: draft.id });
      const playbook = await h.db.playbook.create({
        data: {
          teamId: alpha.id,
          name: 'Playbook B',
          items: { create: [{ strategyId: published.id, position: 0, note: 'Rythme rapide' }] },
        },
      });
      const fromPlaybook = await call(
        coach,
        'POST',
        `/api/v1/training-sessions/${id}/items/from-playbook`,
        {
          playbookId: playbook.id,
        },
      );
      expect(fromPlaybook.json()).toEqual({ added: 1 });
      const plan = (await call(coach, 'GET', `/api/v1/training-sessions/${id}`)).json().plan;
      expect(plan.map((item: { title: string }) => item.title)).toEqual([
        'Échauffement',
        'Exécution B',
        'Brouillon secret',
        'Exécution B',
      ]);
      // Le joueur voit le titre du brouillon, sans lien.
      const seen = (await call(player, 'GET', `/api/v1/training-sessions/${id}`)).json().plan;
      expect(seen[2]).toMatchObject({
        title: 'Brouillon secret',
        strategy: null,
        restricted: true,
      });
      expect(seen[1]).toMatchObject({ strategy: { id: published.id }, restricted: false });
      const ids = plan.map((item: { id: string }) => item.id);
      const reordered = await call(coach, 'PUT', `/api/v1/training-sessions/${id}/items/order`, {
        ids: [...ids].reverse(),
      });
      expect(reordered.statusCode).toBe(204);
      expect(
        (await call(coach, 'PUT', `/api/v1/training-sessions/${id}/items/order`, { ids: [first] }))
          .statusCode,
      ).toBe(400);
      const rated = await call(coach, 'PATCH', `/api/v1/training-sessions/${id}/items/${second}`, {
        status: 'DONE',
        rating: 4,
      });
      expect(rated.statusCode).toBe(204);
      expect(
        (
          await call(coach, 'PATCH', `/api/v1/training-sessions/${id}/items/${second}`, {
            rating: 6,
          })
        ).statusCode,
      ).toBe(400);
      await h.db.strategy.delete({ where: { id: published.id } });
      const after = (await call(coach, 'GET', `/api/v1/training-sessions/${id}`)).json();
      const kept = after.plan.find((item: { id: string }) => item.id === second);
      expect(kept).toMatchObject({
        title: 'Exécution B',
        strategy: null,
        status: 'DONE',
        rating: 4,
      });
      expect(after.plan[0].title).toBe('Exécution B');
    });

    it('évaluation visible du joueur concerné et de l’encadrement seulement, audit sans contenu', async () => {
      const { coach, player, other, alpha } = await squad();
      const id = await session(coach);
      const target = alpha.memberOf(player);
      expect(
        (
          await call(player, 'PATCH', `/api/v1/training-sessions/${id}/participants/${target}`, {
            rating: 5,
          })
        ).statusCode,
      ).toBe(403);
      const evaluated = await call(
        coach,
        'PATCH',
        `/api/v1/training-sessions/${id}/participants/${target}`,
        {
          attendance: 'LATE',
          rating: 3,
          feedback: 'Placement à revoir',
        },
      );
      expect(evaluated.statusCode).toBe(204);
      const own = (await call(player, 'GET', `/api/v1/training-sessions/${id}`)).json();
      const mine = own.participants.find(
        (entry: { member: { id: string } }) => entry.member.id === target,
      );
      expect(mine.evaluation).toMatchObject({
        attendance: 'LATE',
        rating: 3,
        feedback: 'Placement à revoir',
      });
      const seenByOther = (await call(other, 'GET', `/api/v1/training-sessions/${id}`)).json();
      const hidden = seenByOther.participants.find(
        (entry: { member: { id: string } }) => entry.member.id === target,
      );
      expect(hidden.evaluation).toBeNull();
      const audit = await h.db.auditLog.findFirst({ where: { action: 'training.evaluation' } });
      expect(JSON.stringify(audit?.metadata)).not.toContain('Placement');
    });

    it('checklist et commentaires : droits des membres et de l’encadrement', async () => {
      const { coach, player, other } = await squad();
      const id = await session(coach);
      expect(
        (
          await call(player, 'POST', `/api/v1/training-sessions/${id}/checklist`, {
            label: 'Serveur',
          })
        ).statusCode,
      ).toBe(403);
      const item = (
        await call(coach, 'POST', `/api/v1/training-sessions/${id}/checklist`, {
          label: 'Réserver le serveur',
        })
      ).json().id;
      expect(
        (
          await call(player, 'PATCH', `/api/v1/training-sessions/${id}/checklist/${item}`, {
            done: true,
          })
        ).statusCode,
      ).toBe(204);
      expect(
        (
          await call(player, 'PATCH', `/api/v1/training-sessions/${id}/checklist/${item}`, {
            label: 'Autre',
          })
        ).statusCode,
      ).toBe(403);
      const comment = (
        await call(player, 'POST', `/api/v1/training-sessions/${id}/comments`, {
          body: 'Je serai en retard',
        })
      ).json().id;
      expect(
        (
          await call(other, 'PATCH', `/api/v1/training-sessions/${id}/comments/${comment}`, {
            body: 'Modifié',
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (await call(other, 'DELETE', `/api/v1/training-sessions/${id}/comments/${comment}`))
          .statusCode,
      ).toBe(403);
      expect(
        (
          await call(player, 'PATCH', `/api/v1/training-sessions/${id}/comments/${comment}`, {
            body: 'Retard de 10 min',
          })
        ).statusCode,
      ).toBe(204);
      const detail = (await call(other, 'GET', `/api/v1/training-sessions/${id}`)).json();
      expect(detail.checklist[0]).toMatchObject({
        label: 'Réserver le serveur',
        done: true,
        doneBy: { name: 'Joueur' },
      });
      expect(detail.comments[0]).toMatchObject({
        body: 'Retard de 10 min',
        canEdit: false,
        canDelete: false,
      });
      expect(
        (await call(coach, 'DELETE', `/api/v1/training-sessions/${id}/comments/${comment}`))
          .statusCode,
      ).toBe(204);
    });

    it('export iCalendar et compte rendu', async () => {
      const { coach, player } = await squad();
      const id = await session(coach, { location: 'Serveur 1' });
      const reported = await call(coach, 'PATCH', `/api/v1/training-sessions/${id}`, {
        status: 'DONE',
        report: 'Bonnes exécutions, retakes à revoir.',
      });
      expect(reported.statusCode).toBe(204);
      const ics = await call(player, 'GET', `/api/v1/training-sessions/${id}/calendar.ics`);
      expect(ics.statusCode).toBe(200);
      expect(ics.headers['content-type']).toContain('text/calendar');
      expect(ics.body).toContain('SUMMARY:Exécutions B');
      expect(ics.body).toContain('DTSTART:20261221T190000Z');
      expect(ics.body).toContain('LOCATION:Serveur 1');
      const detail = (await call(player, 'GET', `/api/v1/training-sessions/${id}`)).json();
      expect(detail).toMatchObject({
        status: 'DONE',
        report: 'Bonnes exécutions, retakes à revoir.',
      });
      expect(detail.reportedAt).not.toBeNull();
    });
  });

  describe('objectifs et progression', () => {
    it('objectif individuel : créé par le joueur, invisible des autres joueurs, suivi manuel', async () => {
      const { coach, player, other, alpha } = await squad();
      const me = alpha.memberOf(player);
      expect(
        (await call(player, 'POST', '/api/v1/teams/alpha/objectives', { title: 'Collectif' }))
          .statusCode,
      ).toBe(403);
      expect(
        (
          await call(player, 'POST', '/api/v1/teams/alpha/objectives', {
            title: 'Pour un autre',
            memberId: alpha.memberOf(other),
          })
        ).statusCode,
      ).toBe(403);
      const created = await call(player, 'POST', '/api/v1/teams/alpha/objectives', {
        title: 'Réduire le temps de réaction',
        memberId: me,
        measure: 'NUMERIC',
        unit: 'ms',
        baseline: 600,
        target: 500,
        leetifyMetric: 'rating.aim',
      });
      expect(created.statusCode).toBe(201);
      const id = created.json().id;
      expect((await call(other, 'GET', `/api/v1/teams/alpha/objectives/${id}`)).statusCode).toBe(
        404,
      );
      expect(
        (await call(other, 'GET', '/api/v1/teams/alpha/objectives')).json().objectives,
      ).toEqual([]);
      const checkpoint = await call(
        player,
        'POST',
        `/api/v1/teams/alpha/objectives/${id}/checkpoints`,
        {
          value: 550,
          recordedOn: '2026-12-19',
        },
      );
      expect(checkpoint.statusCode).toBe(201);
      const seen = (await call(coach, 'GET', `/api/v1/teams/alpha/objectives/${id}`)).json();
      expect(seen).toMatchObject({
        scope: 'INDIVIDUAL',
        current: { value: 550, recordedOn: '2026-12-19' },
        progress: 0.5,
        leetifyMetric: 'rating.aim',
        canEdit: true,
      });
      expect(seen.checkpoints).toHaveLength(1);
      const collective = await call(coach, 'POST', '/api/v1/teams/alpha/objectives', {
        title: 'Trois séances par semaine',
        measure: 'CHECK',
      });
      expect(collective.statusCode).toBe(201);
      expect(
        (await call(other, 'GET', '/api/v1/teams/alpha/objectives')).json().objectives,
      ).toHaveLength(1);
      const achieved = await call(
        coach,
        'PATCH',
        `/api/v1/teams/alpha/objectives/${collective.json().id}`,
        {
          status: 'ACHIEVED',
        },
      );
      expect(achieved.statusCode).toBe(204);
      expect(
        (
          await call(other, 'PATCH', `/api/v1/teams/alpha/objectives/${collective.json().id}`, {
            status: 'ACTIVE',
          })
        ).statusCode,
      ).toBe(403);
      // Aucune valeur Leetify n'est enregistrée : seule la clé de métrique citée est stockée.
      const row = await h.db.teamObjective.findUniqueOrThrow({ where: { id } });
      expect(row.leetifyMetric).toBe('rating.aim');
      expect(h.leetify).not.toHaveBeenCalled();
    });

    it('progression collective (décomptes) et individuelle (joueur concerné ou encadrement)', async () => {
      const { coach, player, other, alpha } = await squad();
      const recent = new Date(Date.now() - 3 * 86_400_000).toISOString();
      const id = await session(coach, { startsAt: recent });
      const published = await strategy(alpha.id, 'Exécution B', 'PUBLISHED');
      const itemId = (
        await call(coach, 'POST', `/api/v1/training-sessions/${id}/items`, {
          kind: 'STRATEGY',
          refId: published.id,
        })
      ).json().id;
      await call(coach, 'PATCH', `/api/v1/training-sessions/${id}/items/${itemId}`, {
        status: 'DONE',
        rating: 4,
      });
      await call(
        coach,
        'PATCH',
        `/api/v1/training-sessions/${id}/participants/${alpha.memberOf(player)}`,
        {
          attendance: 'PRESENT',
          rating: 5,
        },
      );
      await call(coach, 'PATCH', `/api/v1/training-sessions/${id}`, { status: 'DONE' });
      const collective = (
        await call(player, 'GET', '/api/v1/teams/alpha/progress?timeZone=Europe/Paris')
      ).json();
      expect(collective.sessions).toEqual({ planned: 0, done: 1, cancelled: 0 });
      expect(collective.months).toHaveLength(6);
      expect(collective.plan).toEqual({ total: 1, done: 1, skipped: 0 });
      expect(collective.strategies[0]).toMatchObject({
        strategyId: published.id,
        worked: 1,
        rating: { value: 4, count: 1 },
      });
      expect(collective.attendance).toBeNull();
      const staffView = (await call(coach, 'GET', '/api/v1/teams/alpha/progress')).json();
      expect(staffView.attendance).toMatchObject({ recorded: 1, present: 1 });
      const self = await call(
        player,
        'GET',
        `/api/v1/teams/alpha/progress/members/${alpha.memberOf(player)}`,
      );
      expect(self.json()).toMatchObject({
        attendance: { invited: 1, present: 1 },
        rating: { value: 5, count: 1 },
      });
      expect(
        (await call(other, 'GET', `/api/v1/teams/alpha/progress/members/${alpha.memberOf(player)}`))
          .statusCode,
      ).toBe(403);
    });

    it('exercices : bibliothèque de l’équipe, ajout au plan, suppression sans perte du titre', async () => {
      const { coach, player } = await squad();
      expect(
        (await call(player, 'POST', '/api/v1/teams/alpha/exercises', { title: 'Retakes A' }))
          .statusCode,
      ).toBe(403);
      const exercise = (
        await call(coach, 'POST', '/api/v1/teams/alpha/exercises', {
          title: 'Retakes A',
          category: 'RETAKE',
          durationMinutes: 20,
        })
      ).json().id;
      const id = await session(coach);
      await call(coach, 'POST', `/api/v1/training-sessions/${id}/items`, {
        kind: 'EXERCISE',
        refId: exercise,
      });
      const list = (await call(player, 'GET', '/api/v1/teams/alpha/exercises')).json();
      expect(list.exercises[0]).toMatchObject({ title: 'Retakes A', category: 'RETAKE', usage: 1 });
      expect(
        (await call(coach, 'DELETE', `/api/v1/teams/alpha/exercises/${exercise}`)).statusCode,
      ).toBe(204);
      const plan = (await call(player, 'GET', `/api/v1/training-sessions/${id}`)).json().plan;
      expect(plan[0]).toMatchObject({ title: 'Retakes A', exercise: null });
    });
  });

  describe('matchs', () => {
    async function match(user: User, payload: object = {}) {
      const response = await call(user, 'POST', '/api/v1/teams/alpha/matches', {
        opponentName: 'Adversaire fictif',
        scheduledAt: '2026-12-22T20:00:00.000Z',
        format: 'BO3',
        ...payload,
      });
      expect(response.statusCode).toBe(201);
      return response.json().id as string;
    }

    it('création : pool Active Duty par défaut, exemple de veto du format, droits', async () => {
      await fictiveMaps();
      const { coach, player, outsider } = await squad();
      expect(
        (
          await call(player, 'POST', '/api/v1/teams/alpha/matches', {
            opponentName: 'X',
            scheduledAt: '2026-12-22T20:00:00Z',
          })
        ).statusCode,
      ).toBe(403);
      const id = await match(coach);
      const detail = (await call(player, 'GET', `/api/v1/matches/${id}`)).json();
      expect(detail.veto.pool).toEqual(POOL);
      expect(detail.veto.rule.preset).toBe('bo3-ban-pick-ban');
      expect(detail.vetoIssues).toEqual([]);
      expect(detail).toMatchObject({ format: 'BO3', status: 'SCHEDULED', canManage: false });
      expect((await call(outsider, 'GET', `/api/v1/matches/${id}`)).statusCode).toBe(404);
      expect(
        (
          await call(coach, 'POST', '/api/v1/teams/alpha/matches', {
            opponentName: 'X',
            scheduledAt: '2026-12-22T20:00:00Z',
            pool: ['de_inexistante'],
          })
        ).statusCode,
      ).toBe(400);
    });

    it('veto : contrôles, cartes déduites du veto réel, scores protégés', async () => {
      await fictiveMaps();
      const { coach, player } = await squad();
      const id = await match(coach);
      const veto = (await call(coach, 'GET', `/api/v1/matches/${id}`)).json().veto;
      const save = (body: object, user: User = coach) =>
        call(user, 'PUT', `/api/v1/matches/${id}/veto`, body);
      expect((await save({ veto }, player)).statusCode).toBe(403);
      const outside = await save({
        veto: { ...veto, plan: { ...veto.plan, ours: ['de_ailleurs'] } },
      });
      expect(outside.statusCode).toBe(400);
      expect(outside.json().error.details.issues[0].code).toBe('PLAN_OUTSIDE_POOL');
      const noStarter = await save({ veto: { ...veto, result: POOL.slice(0, 6) } });
      expect(noStarter.statusCode).toBe(400);
      const recorded = await save({
        veto: {
          ...veto,
          starter: 'US',
          plan: { ours: POOL, theirs: [], notes: 'Éviter E' },
          result: POOL.slice(0, 6),
        },
      });
      expect(recorded.statusCode).toBe(204);
      const detail = (await call(player, 'GET', `/api/v1/matches/${id}`)).json();
      expect(
        detail.maps.map((map: { mapSlug: string; pickedBy: string }) => [
          map.mapSlug,
          map.pickedBy,
        ]),
      ).toEqual([
        ['de_fictive_c', 'US'],
        ['de_fictive_d', 'THEM'],
        ['de_fictive_g', 'DECIDER'],
      ]);
      const first = detail.maps[0].id;
      expect(
        (
          await call(coach, 'PATCH', `/api/v1/matches/${id}/maps/${first}`, {
            scoreUs: 13,
            scoreThem: 7,
            startingSide: 'CT',
          })
        ).statusCode,
      ).toBe(204);
      const changed = {
        ...veto,
        starter: 'US',
        plan: { ours: POOL, theirs: [], notes: '' },
        result: ['de_fictive_g', ...POOL.slice(1, 6)],
      };
      const blocked = await save({ veto: changed });
      expect(blocked.statusCode).toBe(409);
      expect(blocked.json().error.details.reason).toBe('MAPS_HAVE_RESULTS');
      expect((await save({ veto: changed, confirmReplace: true })).statusCode).toBe(204);
      const audit = await h.db.auditLog.count({ where: { action: 'match.veto.record' } });
      expect(audit).toBe(2);
      // Règle personnalisée incohérente avec le format.
      const bo1Rule = {
        version: 1,
        preset: null,
        steps: veto.rule.steps.slice(0, 6).map((step: object) => ({ ...step, action: 'BAN' })),
        decider: { side: 'KNIFE' },
      };
      const invalid = await save({ veto: { ...veto, rule: bo1Rule } });
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json().error.details.issues[0]).toMatchObject({
        code: 'PLAYED_COUNT',
        expected: 3,
        actual: 1,
      });
    });

    it('résultat de la série, statut joué, compte rendu', async () => {
      await fictiveMaps();
      const { coach, player } = await squad();
      const id = await match(coach, { format: 'BO1' });
      expect(
        (
          await call(coach, 'PUT', `/api/v1/matches/${id}/maps`, {
            maps: [{ mapSlug: POOL[0] }, { mapSlug: POOL[1] }],
          })
        ).statusCode,
      ).toBe(400);
      await call(coach, 'PUT', `/api/v1/matches/${id}/maps`, {
        maps: [{ mapSlug: POOL[0], pickedBy: 'DECIDER' }],
      });
      const mapId = (await call(coach, 'GET', `/api/v1/matches/${id}`)).json().maps[0].id;
      await call(coach, 'PATCH', `/api/v1/matches/${id}/maps/${mapId}`, {
        scoreUs: 13,
        scoreThem: 11,
      });
      expect(
        (await call(player, 'PATCH', `/api/v1/matches/${id}`, { status: 'PLAYED' })).statusCode,
      ).toBe(403);
      await call(coach, 'PATCH', `/api/v1/matches/${id}`, {
        status: 'PLAYED',
        report: 'Victoire serrée.',
      });
      const list = (await call(player, 'GET', '/api/v1/teams/alpha/matches')).json();
      expect(list.matches[0]).toMatchObject({ status: 'PLAYED', series: { us: 1, them: 0 } });
      expect(await h.db.auditLog.count({ where: { action: 'match.result' } })).toBe(1);
    });

    it('lien Leetify : match de son propre historique uniquement, identifiant seul en base', async () => {
      const { coach, player, other } = await squad();
      h.leetify.mockImplementation(async (input) => {
        const url = new URL(input);
        if (url.pathname === '/v3/profile/matches') {
          return json(fictiveMatches(url.searchParams.get('steam64_id') ?? ''));
        }
        return json({ error: 'not found' }, 404);
      });
      const id = await match(coach, { format: 'BO1', pool: [FICTIVE_MAP] });
      await call(coach, 'PUT', `/api/v1/matches/${id}/maps`, { maps: [{ mapSlug: FICTIVE_MAP }] });
      const mapId = (await call(coach, 'GET', `/api/v1/matches/${id}`)).json().maps[0].id;
      const link = (user: User, gameId: string) =>
        call(user, 'PUT', `/api/v1/matches/${id}/maps/${mapId}/leetify`, { gameId });
      const missing = await link(player, 'fff00000-0000-4000-8000-999999999999');
      expect(missing.statusCode).toBe(404);
      expect(missing.json().error.details.reason).toBe('LEETIFY_MATCH_NOT_IN_HISTORY');
      expect((await link(player, fictiveGameId(1))).statusCode).toBe(204);
      const detail = (await call(other, 'GET', `/api/v1/matches/${id}`)).json();
      expect(detail.maps[0].leetify).toMatchObject({
        gameId: fictiveGameId(1),
        linkedBy: { name: 'Joueur' },
        canUnlink: false,
      });
      const row = await h.db.matchMap.findUniqueOrThrow({ where: { id: mapId } });
      expect(row.leetifyGameId).toBe(fictiveGameId(1));
      expect(JSON.stringify(row)).not.toContain('team_scores');
      expect(
        (await call(other, 'DELETE', `/api/v1/matches/${id}/maps/${mapId}/leetify`)).statusCode,
      ).toBe(403);
      expect(
        (await call(coach, 'DELETE', `/api/v1/matches/${id}/maps/${mapId}/leetify`)).statusCode,
      ).toBe(204);
    });

    it('lien Leetify : carte différente refusée', async () => {
      await fictiveMaps();
      const { coach, player } = await squad();
      h.leetify.mockImplementation(async (input) => {
        const url = new URL(input);
        return json(fictiveMatches(url.searchParams.get('steam64_id') ?? ''));
      });
      const id = await match(coach, { format: 'BO1' });
      await call(coach, 'PUT', `/api/v1/matches/${id}/maps`, { maps: [{ mapSlug: POOL[0] }] });
      const mapId = (await call(coach, 'GET', `/api/v1/matches/${id}`)).json().maps[0].id;
      const mismatch = await call(player, 'PUT', `/api/v1/matches/${id}/maps/${mapId}/leetify`, {
        gameId: fictiveGameId(2),
      });
      expect(mismatch.statusCode).toBe(400);
      expect(mismatch.json().error.details.reason).toBe('LEETIFY_MAP_MISMATCH');
    });

    it('préparation : ressources de l’équipe, carte du pool, brouillons masqués', async () => {
      await fictiveMaps();
      const { coach, player, alpha, beta } = await squad();
      const id = await match(coach);
      const draft = await strategy(alpha.id, 'Anti-éco', 'DRAFT');
      const foreign = await strategy(beta.id, 'Adverse', 'PUBLISHED');
      const add = (payload: object) => call(coach, 'POST', `/api/v1/matches/${id}/prep`, payload);
      expect((await add({ kind: 'STRATEGY', refId: foreign.id })).statusCode).toBe(400);
      expect(
        (await add({ kind: 'STRATEGY', refId: draft.id, mapSlug: 'de_ailleurs' })).statusCode,
      ).toBe(400);
      expect(
        (await add({ kind: 'STRATEGY', refId: draft.id, mapSlug: POOL[2], note: 'Si éco adverse' }))
          .statusCode,
      ).toBe(201);
      const seen = (await call(player, 'GET', `/api/v1/matches/${id}`)).json().prep;
      expect(seen[0]).toMatchObject({
        title: 'Anti-éco',
        refId: null,
        restricted: true,
        mapSlug: POOL[2],
      });
      const staff = (await call(coach, 'GET', `/api/v1/matches/${id}`)).json().prep;
      expect(staff[0]).toMatchObject({ refId: draft.id, restricted: false });
      const responsibility = await call(
        coach,
        'PATCH',
        `/api/v1/matches/${id}/participants/${alpha.memberOf(player)}`,
        {
          responsibility: 'AWP, appels B',
        },
      );
      expect(responsibility.statusCode).toBe(204);
    });

    it('séance liée au match, agenda des deux types, suppression en cascade avec l’équipe', async () => {
      await fictiveMaps();
      const { coach, player, alpha } = await squad();
      const matchId = await match(coach);
      const sessionId = await session(coach, { matchId });
      const detail = (await call(player, 'GET', `/api/v1/matches/${matchId}`)).json();
      expect(detail.trainings).toEqual([expect.objectContaining({ id: sessionId })]);
      const agenda = (
        await call(
          player,
          'GET',
          '/api/v1/users/me/agenda?from=2026-12-01T00:00:00Z&to=2027-01-01T00:00:00Z',
        )
      ).json();
      expect(agenda.events.map((event: { type: string }) => event.type)).toEqual([
        'TRAINING',
        'MATCH',
      ]);
      await h.db.team.delete({ where: { id: alpha.id } });
      expect(await h.db.match.count()).toBe(0);
      expect(await h.db.trainingSession.count()).toBe(0);
    });
  });

  describe('RGPD', () => {
    it('export des participations et suppression du compte', async () => {
      const { coach, player, alpha } = await squad();
      const id = await session(coach);
      await call(player, 'PUT', `/api/v1/training-sessions/${id}/availability`, {
        availability: 'MAYBE',
      });
      await call(
        coach,
        'PATCH',
        `/api/v1/training-sessions/${id}/participants/${alpha.memberOf(player)}`,
        { rating: 4 },
      );
      await call(player, 'POST', `/api/v1/training-sessions/${id}/comments`, { body: 'Présent' });
      const exported = (await call(player, 'GET', '/api/v1/users/me/export')).json();
      const membership = exported.user.memberships[0];
      expect(membership.trainingParticipations[0]).toMatchObject({
        availability: 'MAYBE',
        rating: 4,
      });
      expect(exported.user.eventComments[0]).toMatchObject({
        body: 'Présent',
        trainingSessionId: id,
      });
      const deleted = await call(player, 'DELETE', '/api/v1/users/me', { confirmation: 'DELETE' });
      expect(deleted.statusCode).toBe(204);
      expect(await h.db.trainingParticipant.count({ where: { sessionId: id } })).toBe(3);
      expect(await h.db.eventComment.count()).toBe(0);
    });
  });
});
