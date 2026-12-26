import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { readFile } from 'node:fs/promises';
import { classAgendaRouter, resetAgendaSchemaCache } from './classAgenda';

const { PGlite } = await import('@electric-sql/pglite');

async function createAgendaFixture() {
  resetAgendaSchemaCache();
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE TABLE public.users(id text PRIMARY KEY, username text, role text, athlete_id text);
    CREATE TABLE public.athletes(id text PRIMARY KEY, name text, modality text);
    INSERT INTO public.athletes(id, name, modality) VALUES ('ath-1', 'João Silva', 'Tênis'), ('ath-2', 'Maria Souza', 'Corrida');
  `);
  await db.exec(await readFile(new URL('accounts-schema.sql', import.meta.url), 'utf8'));
  const orgA = '11111111-1111-4111-8111-111111111111';
  const orgB = '22222222-2222-4222-8222-222222222222';
  await db.query('INSERT INTO lb_accounts.organizations(id, name) VALUES($1, $2), ($3, $4)', [orgA, 'Org A', orgB, 'Org B']);
  await db.query('INSERT INTO lb_accounts.athlete_scopes(athlete_id, organization_id) VALUES($1, $2), ($3, $4)', ['ath-1', orgA, 'ath-2', orgB]);

  const poolAdapter = {
    query: (sql: string, params?: any[]) => db.query(sql, params),
    connect: async () => ({
      query: (sql: string, params?: any[]) => db.query(sql, params),
      release: () => {},
    }),
  } as any;

  let currentUser: any = { id: 'coach-a', role: 'coach', organizationId: orgA };

  const app = express();
  app.use(express.json());
  app.use(
    '/api/agenda',
    classAgendaRouter(poolAdapter, (req: any, _res, next) => {
      req.user = currentUser;
      req.account = {
        user_id: currentUser.id,
        role: currentUser.role,
        organization_id: currentUser.organizationId,
      };
      next();
    })
  );

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as any).port}/api/agenda`;

  const reqJson = async (path: string, method = 'GET', body?: any) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };

  return {
    db,
    orgA,
    orgB,
    setUser: (u: any) => {
      currentUser = u;
    },
    reqJson,
    close: async () => {
      await new Promise<void>((r) => server.close(() => r()));
      await db.close();
    },
  };
}

test('agenda supports recurring slots, 1-click OK/missed, archiving, and monthly closing', async () => {
  const fx = await createAgendaFixture();
  try {
    // 1. Create Mon (1) and Wed (3) recurring slots for João at 08:00, R$ 80,00
    const created = await fx.reqJson('/slots', 'POST', {
      athleteId: 'ath-1',
      studentName: 'João Silva',
      weekdays: [1, 3],
      startTime: '08:00',
      durationMinutes: 60,
      priceCents: 8000,
      color: 'emerald',
      activeFrom: '2026-12-01',
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.slots.length, 2);
    const monSlot = created.json.slots.find((s: any) => s.weekday === 1);
    const wedSlot = created.json.slots.find((s: any) => s.weekday === 3);
    assert.ok(monSlot && wedSlot);

    // 2. Fetch week 2026-12-07 (Mon) .. 2026-12-13 (Sun)
    const week = await fx.reqJson('/range?start=2026-12-07&end=2026-12-13');
    assert.equal(week.status, 200);
    assert.equal(week.json.events.length, 2);
    assert.equal(week.json.events[0].sessionDate, '2026-12-07');
    assert.equal(week.json.events[0].status, 'scheduled');
    assert.equal(week.json.events[1].sessionDate, '2026-12-09');

    // 3. Mark Monday 2026-12-07 as OK (completed) and Wednesday 2026-12-09 as missed (não dada)
    const markMon = await fx.reqJson('/mark', 'POST', {
      slotId: monSlot.id,
      sessionDate: '2026-12-07',
      status: 'completed',
    });
    assert.equal(markMon.status, 200);
    assert.equal(markMon.json.session.status, 'completed');

    const markWed = await fx.reqJson('/mark', 'POST', {
      slotId: wedSlot.id,
      sessionDate: '2026-12-09',
      status: 'missed',
      absenceActor: 'student',
      absenceReason: 'Viagem a trabalho',
    });
    assert.equal(markWed.status, 200);
    assert.equal(markWed.json.session.status, 'missed');
    assert.equal(markWed.json.session.absenceActor, 'student');
    assert.equal(markWed.json.session.absenceReason, 'Viagem a trabalho');

    // Re-marking same slot+date as completed clears absence fields atomically
    const remarkWed = await fx.reqJson('/mark', 'POST', {
      slotId: wedSlot.id,
      sessionDate: '2026-12-09',
      status: 'completed',
    });
    assert.equal(remarkWed.status, 200);
    assert.equal(remarkWed.json.session.status, 'completed');
    assert.equal(remarkWed.json.session.absenceActor, '');
    assert.equal(remarkWed.json.session.absenceReason, '');

    // Flip back to missed with coach absence reason
    await fx.reqJson('/mark', 'POST', {
      slotId: wedSlot.id,
      sessionDate: '2026-12-09',
      status: 'missed',
      absenceActor: 'coach',
      absenceReason: 'Chuva na quadra',
    });

    // 4. Add one-off class for regular student without athlete profile
    const oneOff = await fx.reqJson('/sessions', 'POST', {
      studentName: 'Carlos Particular',
      sessionDate: '2026-12-10',
      startTime: '18:00',
      durationMinutes: 60,
      priceCents: 10000,
      status: 'completed',
    });
    assert.equal(oneOff.status, 201);

    // 5. Archive Mon slot starting 2026-12-14 -> 2026-12-07 stays intact, 2026-12-14 disappears
    const arch = await fx.reqJson(`/slots/${monSlot.id}/archive`, 'POST', { archivedOn: '2026-12-14' });
    assert.equal(arch.status, 200);
    const nextWeek = await fx.reqJson('/range?start=2026-12-14&end=2026-12-20');
    assert.equal(nextWeek.json.events.some((e: any) => e.slotId === monSlot.id), false);
    assert.equal(nextWeek.json.events.some((e: any) => e.slotId === wedSlot.id), true);

    // 6. Monthly closing summary for 2026-12
    const sum = await fx.reqJson('/summary?month=2026-12');
    assert.equal(sum.status, 200);
    assert.equal(sum.json.totals.totalCompletedClasses, 2); // João Dec 7 + Carlos Dec 10
    assert.equal(sum.json.totals.totalMissedClasses, 1); // João Dec 9
    assert.equal(sum.json.totals.totalOpenCents, 18000);

    const joaoSummary = sum.json.students.find((s: any) => s.studentName === 'João Silva');
    assert.ok(joaoSummary);
    assert.equal(joaoSummary.completedCount, 1);
    assert.equal(joaoSummary.missedCount, 1);
    assert.equal(joaoSummary.openCents, 8000);
    assert.equal(joaoSummary.missedItems.length, 1);
    assert.equal(joaoSummary.missedItems[0].absenceActor, 'coach');
    assert.equal(joaoSummary.missedItems[0].absenceReason, 'Chuva na quadra');

    // 7. Close João's open class in Dec 2026
    const closed = await fx.reqJson('/close-month', 'POST', {
      month: '2026-12',
      studentKey: joaoSummary.studentKey,
      studentName: joaoSummary.studentName,
      athleteId: joaoSummary.athleteId,
      sessionIds: joaoSummary.openSessionIds,
      method: 'pix',
      paidOn: '2026-12-12',
    });
    assert.equal(closed.status, 201);
    assert.equal(closed.json.amountCents, 8000);

    // Closed session cannot be mutated until reopened
    const blockedEdit = await fx.reqJson('/mark', 'POST', {
      slotId: monSlot.id,
      sessionDate: '2026-12-07',
      status: 'missed',
    });
    assert.equal(blockedEdit.status, 400);

    // Void/reopen closing
    const voided = await fx.reqJson(`/closings/${closed.json.closingId}/void`, 'POST', {});
    assert.equal(voided.status, 200);

    const sumAfterVoid = await fx.reqJson('/summary?month=2026-12');
    assert.equal(sumAfterVoid.json.totals.totalClosedCents, 0);
    assert.equal(sumAfterVoid.json.totals.totalOpenCents, 18000);
  } finally {
    await fx.close();
  }
});

test('agenda enforces coach role, supervision read-only, and organization scope', async () => {
  const fx = await createAgendaFixture();
  try {
    // Coach A creates slot for athlete in Org A
    const s = await fx.reqJson('/slots', 'POST', {
      athleteId: 'ath-1',
      studentName: 'João Silva',
      weekdays: [2],
      startTime: '09:00',
      priceCents: 7000,
      activeFrom: '2026-12-01',
    });
    assert.equal(s.status, 201);
    const slotId = s.json.slots[0].id;

    // Cross-org athlete reference is denied
    const crossAth = await fx.reqJson('/slots', 'POST', {
      athleteId: 'ath-2',
      studentName: 'Maria Souza',
      weekdays: [2],
      startTime: '10:00',
      priceCents: 7000,
    });
    assert.equal(crossAth.status, 403);

    // Athlete role is forbidden
    fx.setUser({ id: 'student-1', role: 'athlete', organizationId: fx.orgA });
    assert.equal((await fx.reqJson('/range?start=2026-12-07&end=2026-12-13')).status, 403);

    // Supervised coach cannot mutate
    fx.setUser({ id: 'coach-a', role: 'coach', organizationId: fx.orgA, supervision: true });
    assert.equal((await fx.reqJson('/range?start=2026-12-07&end=2026-12-13')).status, 200);
    assert.equal(
      (await fx.reqJson('/mark', 'POST', { slotId, sessionDate: '2026-12-08', status: 'completed' })).status,
      403
    );

    // Coach B cannot see or mark Coach A's slot
    fx.setUser({ id: 'coach-b', role: 'coach', organizationId: fx.orgB });
    const rangeB = await fx.reqJson('/range?start=2026-12-07&end=2026-12-13');
    assert.equal(rangeB.status, 200);
    assert.equal(rangeB.json.events.length, 0);
    assert.equal(
      (await fx.reqJson('/mark', 'POST', { slotId, sessionDate: '2026-12-08', status: 'completed' })).status,
      404
    );
  } finally {
    await fx.close();
  }
});

test('agenda supports temporary pause (Férias/Viagem), indefinite unlink, and reactivation', async () => {
  const fx = await createAgendaFixture();
  try {
    const created = await fx.reqJson('/slots', 'POST', {
      athleteId: 'ath-1',
      studentName: 'João Silva',
      weekdays: [1, 3],
      startTime: '08:00',
      priceCents: 9000,
      activeFrom: '2026-12-01',
    });
    assert.equal(created.status, 201);
    const monSlot = created.json.slots.find((s: any) => s.weekday === 1);

    // Mark Dec 7 completed before pausing
    const marked = await fx.reqJson('/mark', 'POST', {
      slotId: monSlot.id,
      sessionDate: '2026-12-07',
      status: 'completed',
    });
    assert.equal(marked.status, 200);

    // Temporary pause (Férias) from Dec 14 to Dec 25 across all student slots
    const paused = await fx.reqJson('/unlink', 'POST', {
      mode: 'temporary',
      scopeType: 'student',
      athleteId: 'ath-1',
      studentName: 'João Silva',
      pausedFrom: '2026-12-14',
      pausedUntil: '2026-12-25',
      reason: 'Férias',
    });
    assert.equal(paused.status, 200);
    assert.equal(paused.json.updatedCount, 2);

    // Week inside pause (Dec 14..20) has 0 events; prior Dec 7 still shows in earlier week
    const pausedWeek = await fx.reqJson('/range?start=2026-12-14&end=2026-12-20');
    assert.equal(pausedWeek.json.events.length, 0);
    const priorWeek = await fx.reqJson('/range?start=2026-12-07&end=2026-12-13');
    assert.equal(priorWeek.json.events.some((e: any) => e.sessionDate === '2026-12-07' && e.status === 'completed'), true);

    // Week after pause (Dec 28..Jan 3) resumes automatically
    const resumedWeek = await fx.reqJson('/range?start=2026-12-28&end=2027-01-03');
    assert.equal(resumedWeek.json.events.length, 2);

    // Indefinite unlink starting Dec 28
    const unlinked = await fx.reqJson('/unlink', 'POST', {
      mode: 'indefinite',
      scopeType: 'student',
      athleteId: 'ath-1',
      studentName: 'João Silva',
      effectiveFrom: '2026-12-28',
      reason: 'Parou de treinar',
    });
    assert.equal(unlinked.status, 200);

    const afterUnlink = await fx.reqJson('/range?start=2026-12-28&end=2027-01-03');
    assert.equal(afterUnlink.json.events.length, 0);
    assert.equal(afterUnlink.json.allSlots.length, 2);

    // Reactivate student
    const reactivated = await fx.reqJson('/unlink', 'POST', {
      mode: 'reactivate',
      scopeType: 'student',
      athleteId: 'ath-1',
      studentName: 'João Silva',
    });
    assert.equal(reactivated.status, 200);

    const afterReactivate = await fx.reqJson('/range?start=2026-12-28&end=2027-01-03');
    assert.equal(afterReactivate.json.events.length, 2);
  } finally {
    await fx.close();
  }
});

test('agenda supports bulk editing student training days and hours while preserving completed history', async () => {
  const fx = await createAgendaFixture();
  try {
    // 1. Create Mon/Wed/Fri at 08:00 for João starting Dec 7
    const created = await fx.reqJson('/slots', 'POST', {
      athleteId: 'ath-1',
      studentName: 'João Silva',
      weekdays: [1, 3, 5],
      startTime: '08:00',
      durationMinutes: 60,
      priceCents: 8000,
      activeFrom: '2026-12-07',
    });
    assert.equal(created.status, 201);

    // 2. Realize mistake: switch to Tue (2) at 09:00 and Thu (4) at 10:30, 90m, R$ 120
    const edited1 = await fx.reqJson('/student-schedule', 'PUT', {
      athleteId: 'ath-1',
      studentName: 'João Silva',
      items: [
        { weekday: 2, startTime: '09:00' },
        { weekday: 4, startTime: '10:30' },
      ],
      durationMinutes: 90,
      priceCents: 12000,
      color: 'blue',
      note: 'Quadra 2',
      effectiveFrom: '2026-12-07',
    });
    assert.equal(edited1.status, 200);
    assert.equal(edited1.json.deletedCount, 3);
    assert.equal(edited1.json.slots.length, 2);

    const week1 = await fx.reqJson('/range?start=2026-12-07&end=2026-12-13');
    assert.equal(week1.json.events.length, 2);
    assert.equal(week1.json.events[0].sessionDate, '2026-12-08');
    assert.equal(week1.json.events[0].startTime, '09:00');
    assert.equal(week1.json.events[0].durationMinutes, 90);
    assert.equal(week1.json.events[0].priceCents, 12000);
    assert.equal(week1.json.events[1].sessionDate, '2026-12-10');
    assert.equal(week1.json.events[1].startTime, '10:30');

    // 3. Mark Tue 2026-12-08 as completed, then switch back to Mon/Wed at 07:30
    const tueSlot = edited1.json.slots.find((s: any) => s.weekday === 2);
    const marked = await fx.reqJson('/mark', 'POST', {
      slotId: tueSlot.id,
      sessionDate: '2026-12-08',
      status: 'completed',
    });
    assert.equal(marked.status, 200);

    const edited2 = await fx.reqJson('/student-schedule', 'PUT', {
      athleteId: 'ath-1',
      studentName: 'João Silva',
      items: [
        { weekday: 1, startTime: '07:30' },
        { weekday: 3, startTime: '07:30' },
      ],
      durationMinutes: 60,
      priceCents: 12000,
      effectiveFrom: '2026-12-07',
    });
    assert.equal(edited2.status, 200);
    assert.equal(edited2.json.archivedCount, 1); // Tue had completed class -> archived, not deleted
    assert.equal(edited2.json.deletedCount, 1); // Thu had no outcomes -> deleted

    // Completed Tue Dec 8 stays visible in week1 & monthly summary alongside Mon Dec 7 & Wed Dec 9
    const week1After = await fx.reqJson('/range?start=2026-12-07&end=2026-12-13');
    assert.equal(
      week1After.json.events.some((e: any) => e.sessionDate === '2026-12-08' && e.status === 'completed'),
      true
    );
    assert.equal(
      week1After.json.events.some((e: any) => e.sessionDate === '2026-12-07' && e.startTime === '07:30'),
      true
    );
    assert.equal(
      week1After.json.events.some((e: any) => e.sessionDate === '2026-12-09' && e.startTime === '07:30'),
      true
    );

    const sum = await fx.reqJson('/summary?month=2026-12');
    assert.equal(sum.json.totals.totalCompletedClasses, 1);
    assert.equal(sum.json.totals.totalOpenCents, 12000);

    // 4. One-off session date + time correction via /mark
    const oneOff = await fx.reqJson('/sessions', 'POST', {
      studentName: 'Lucas Avulso',
      sessionDate: '2026-12-10',
      startTime: '14:00',
      priceCents: 9000,
    });
    assert.equal(oneOff.status, 201);
    const movedOneOff = await fx.reqJson('/mark', 'POST', {
      sessionId: oneOff.json.session.id,
      sessionDate: '2026-12-11',
      status: 'scheduled',
      startTime: '16:00',
    });
    assert.equal(movedOneOff.status, 200);
    assert.equal(movedOneOff.json.session.sessionDate, '2026-12-11');
    assert.equal(movedOneOff.json.session.startTime, '16:00');
  } finally {
    await fx.close();
  }
});

test('agenda supports rescheduling a single recurring class occurrence date and exact time without altering other weeks', async () => {
  const fx = await createAgendaFixture();
  try {
    // Thursday (4) recurring slot at 17:00, R$ 75,00
    const created = await fx.reqJson('/slots', 'POST', {
      athleteId: 'ath-1',
      studentName: 'Pietro Zaniratto',
      weekdays: [4],
      startTime: '17:00',
      durationMinutes: 60,
      priceCents: 7500,
      activeFrom: '2026-12-01',
    });
    assert.equal(created.status, 201);
    const thuSlot = created.json.slots[0];

    // 1. Move materialized Thu 2026-12-10 17:00 -> Fri 2026-12-11 10:15
    const moved = await fx.reqJson('/mark', 'POST', {
      sessionId: null,
      slotId: thuSlot.id,
      sessionDate: '2026-12-10',
      newSessionDate: '2026-12-11',
      status: 'scheduled',
      startTime: '10:15',
      durationMinutes: 60,
      priceCents: 7500,
      note: 'Troca pontual',
    });
    assert.equal(moved.status, 200);
    assert.equal(moved.json.session.sessionDate, '2026-12-11');
    assert.equal(moved.json.session.startTime, '10:15');
    assert.equal(moved.json.session.slotId, null);

    // Original Thu 10/12 must NOT reappear; Fri 11/12 10:15 appears; next week Thu 17/12 17:00 stays intact
    const weekDec7 = await fx.reqJson('/range?start=2026-12-07&end=2026-12-13');
    assert.equal(weekDec7.status, 200);
    assert.equal(weekDec7.json.events.length, 1);
    assert.equal(weekDec7.json.events[0].sessionDate, '2026-12-11');
    assert.equal(weekDec7.json.events[0].startTime, '10:15');
    assert.equal(weekDec7.json.events[0].note, 'Troca pontual');

    const weekDec14 = await fx.reqJson('/range?start=2026-12-14&end=2026-12-20');
    assert.equal(weekDec14.json.events.length, 1);
    assert.equal(weekDec14.json.events[0].sessionDate, '2026-12-17');
    assert.equal(weekDec14.json.events[0].startTime, '17:00');

    // 2. Move the already-rescheduled Fri 11/12 class again via newSessionDate to Sat 12/12 09:45
    const movedAgain = await fx.reqJson('/mark', 'POST', {
      sessionId: moved.json.session.id,
      slotId: null,
      sessionDate: '2026-12-11',
      newSessionDate: '2026-12-12',
      status: 'scheduled',
      startTime: '09:45',
    });
    assert.equal(movedAgain.status, 200);
    assert.equal(movedAgain.json.session.sessionDate, '2026-12-12');
    assert.equal(movedAgain.json.session.startTime, '09:45');

    // 3. Mark Thu 17/12 completed first, then reschedule it to Fri 18/12 11:20 -> no double counting in summary
    const markedDec17 = await fx.reqJson('/mark', 'POST', {
      slotId: thuSlot.id,
      sessionDate: '2026-12-17',
      status: 'completed',
    });
    assert.equal(markedDec17.status, 200);

    const movedCompleted = await fx.reqJson('/mark', 'POST', {
      sessionId: markedDec17.json.session.id,
      slotId: thuSlot.id,
      sessionDate: '2026-12-17',
      newSessionDate: '2026-12-18',
      status: 'completed',
      startTime: '11:20',
    });
    assert.equal(movedCompleted.status, 200);
    assert.equal(movedCompleted.json.session.sessionDate, '2026-12-18');
    assert.equal(movedCompleted.json.session.startTime, '11:20');

    const decSummary = await fx.reqJson('/summary?month=2026-12');
    assert.equal(decSummary.status, 200);
    assert.equal(decSummary.json.totals.totalCompletedClasses, 1);
    assert.equal(decSummary.json.totals.totalOpenCents, 7500);

    // 4. Closed session cannot be moved
    const pietroSum = decSummary.json.students[0];
    const closed = await fx.reqJson('/close-month', 'POST', {
      month: '2026-12',
      studentKey: pietroSum.studentKey,
      studentName: pietroSum.studentName,
      athleteId: pietroSum.athleteId,
      sessionIds: pietroSum.openSessionIds,
      method: 'pix',
      paidOn: '2026-12-20',
    });
    assert.equal(closed.status, 201);

    const blockedMove = await fx.reqJson('/mark', 'POST', {
      sessionId: movedCompleted.json.session.id,
      slotId: null,
      sessionDate: '2026-12-18',
      newSessionDate: '2026-12-19',
      status: 'completed',
    });
    assert.equal(blockedMove.status, 400);
  } finally {
    await fx.close();
  }
});

test('agenda closing supports selecting specific classes including previous month and adding more classes to an existing closing', async () => {
  const fx = await createAgendaFixture();
  try {
    // Student João has 1 open completed class in Nov 2026 (28/11) and 2 open completed classes in Dec 2026 (02/12, 09/12)
    const novClass = await fx.reqJson('/sessions', 'POST', {
      athleteId: 'ath-1',
      studentName: 'João Silva',
      sessionDate: '2026-11-28',
      startTime: '09:00',
      priceCents: 8000,
      status: 'completed',
    });
    const decClass1 = await fx.reqJson('/sessions', 'POST', {
      athleteId: 'ath-1',
      studentName: 'João Silva',
      sessionDate: '2026-12-02',
      startTime: '09:00',
      priceCents: 8000,
      status: 'completed',
    });
    const decClass2 = await fx.reqJson('/sessions', 'POST', {
      athleteId: 'ath-1',
      studentName: 'João Silva',
      sessionDate: '2026-12-09',
      startTime: '09:00',
      priceCents: 9000,
      status: 'completed',
    });
    // Another student's open class (cannot be mixed into João's closing)
    const otherStudentClass = await fx.reqJson('/sessions', 'POST', {
      studentName: 'Outro Aluno',
      sessionDate: '2026-12-03',
      startTime: '10:00',
      priceCents: 7000,
      status: 'completed',
    });
    assert.equal(novClass.status, 201);
    assert.equal(decClass1.status, 201);
    assert.equal(decClass2.status, 201);
    assert.equal(otherStudentClass.status, 201);

    // 1. Check /summary?month=2026-12 surfaces openSessions AND otherMonthsOpenSessions
    const sumBefore = await fx.reqJson('/summary?month=2026-12');
    assert.equal(sumBefore.status, 200);
    const joaoBefore = sumBefore.json.students.find((s: any) => s.studentName === 'João Silva');
    assert.ok(joaoBefore);
    assert.equal(joaoBefore.openSessions.length, 2);
    assert.equal(joaoBefore.otherMonthsOpenSessions.length, 1);
    assert.equal(joaoBefore.otherMonthsOpenSessions[0].id, novClass.json.session.id);
    assert.equal(joaoBefore.otherMonthsOpenCents, 8000);

    // 2. Reject mixing sessions from another student
    const mixedReject = await fx.reqJson('/close-month', 'POST', {
      month: '2026-12',
      studentKey: joaoBefore.studentKey,
      studentName: joaoBefore.studentName,
      athleteId: joaoBefore.athleteId,
      sessionIds: [decClass1.json.session.id, otherStudentClass.json.session.id],
      method: 'pix',
      paidOn: '2026-12-10',
    });
    assert.equal(mixedReject.status, 400);

    // 3. Close ONLY Nov 28 + Dec 02 (leaving Dec 09 open)
    const closedPartial = await fx.reqJson('/close-month', 'POST', {
      month: '2026-12',
      studentKey: joaoBefore.studentKey,
      studentName: joaoBefore.studentName,
      athleteId: joaoBefore.athleteId,
      sessionIds: [novClass.json.session.id, decClass1.json.session.id],
      method: 'pix',
      paidOn: '2026-12-10',
      note: 'Pacote parcial',
    });
    assert.equal(closedPartial.status, 201);
    assert.equal(closedPartial.json.sessionsCount, 2);
    assert.equal(closedPartial.json.amountCents, 16000);

    const sumMid = await fx.reqJson('/summary?month=2026-12');
    const joaoMid = sumMid.json.students.find((s: any) => s.studentName === 'João Silva');
    assert.equal(joaoMid.openSessionIds.length, 1);
    assert.equal(joaoMid.openSessionIds[0], decClass2.json.session.id);
    assert.equal(joaoMid.otherMonthsOpenSessions.length, 0);
    assert.equal(joaoMid.closings[0].sessionsCount, 2);
    assert.deepEqual(joaoMid.closings[0].sessionDates, ['2026-11-28', '2026-12-02']);

    // November summary must show Nov 28 as closed (openCents = 0)
    const novSum = await fx.reqJson('/summary?month=2026-11');
    const joaoNov = novSum.json.students.find((s: any) => s.studentName === 'João Silva');
    assert.equal(joaoNov.openCents, 0);
    assert.equal(joaoNov.openSessionIds.length, 0);

    // 4. Append Dec 09 to the already-created closing
    const appended = await fx.reqJson(`/closings/${closedPartial.json.closingId}/add-sessions`, 'POST', {
      sessionIds: [decClass2.json.session.id],
    });
    assert.equal(appended.status, 200);
    assert.equal(appended.json.addedCount, 1);
    assert.equal(appended.json.sessionsCount, 3);
    assert.equal(appended.json.amountCents, 25000);

    const sumAfterAppend = await fx.reqJson('/summary?month=2026-12');
    const joaoAfterAppend = sumAfterAppend.json.students.find((s: any) => s.studentName === 'João Silva');
    assert.equal(joaoAfterAppend.openSessionIds.length, 0);
    assert.equal(joaoAfterAppend.openCents, 0);
    assert.equal(joaoAfterAppend.closings[0].sessionsCount, 3);
    assert.equal(joaoAfterAppend.closings[0].amountCents, 25000);
    assert.deepEqual(joaoAfterAppend.closings[0].sessionDates, ['2026-11-28', '2026-12-02', '2026-12-09']);

    // 5. Reopen closing frees all 3 sessions across Nov + Dec
    const voided = await fx.reqJson(`/closings/${closedPartial.json.closingId}/void`, 'POST', {});
    assert.equal(voided.status, 200);
    const sumAfterVoid = await fx.reqJson('/summary?month=2026-12');
    const joaoAfterVoid = sumAfterVoid.json.students.find((s: any) => s.studentName === 'João Silva');
    assert.equal(joaoAfterVoid.openSessionIds.length, 2);
    assert.equal(joaoAfterVoid.otherMonthsOpenSessions.length, 1);
  } finally {
    await fx.close();
  }
});

test('agenda supports start and inclusive end dates for monthly, quarterly, and custom plans in past or future months', async () => {
  const fx = await createAgendaFixture();
  try {
    // Reject invalid end date before start date
    const invalid = await fx.reqJson('/slots', 'POST', {
      athleteId: 'ath-1',
      studentName: 'João Silva',
      weekdays: [1],
      startTime: '08:00',
      priceCents: 8000,
      activeFrom: '2026-12-10',
      endsOn: '2026-12-01',
    });
    assert.equal(invalid.status, 400);

    // 1. Previous month monthly plan: Mon (1) Nov 01 .. Nov 30 (2026-11-30 is Monday!)
    const novPlan = await fx.reqJson('/slots', 'POST', {
      athleteId: 'ath-1',
      studentName: 'João Silva',
      weekdays: [1],
      startTime: '08:00',
      priceCents: 8000,
      activeFrom: '2026-11-01',
      endsOn: '2026-11-30',
    });
    assert.equal(novPlan.status, 201);
    assert.equal(novPlan.json.slots[0].activeFrom, '2026-11-01');
    assert.equal(novPlan.json.slots[0].endsOn, '2026-11-30');
    assert.equal(novPlan.json.slots[0].archivedOn, '2026-12-01');

    // Week of Nov 30 .. Dec 06 includes Nov 30 Monday, excludes Dec 07 Monday
    const novEndWeek = await fx.reqJson('/range?start=2026-11-30&end=2026-12-06');
    assert.equal(novEndWeek.json.events.length, 1);
    assert.equal(novEndWeek.json.events[0].sessionDate, '2026-11-30');

    const decFirstWeek = await fx.reqJson('/range?start=2026-12-07&end=2026-12-13');
    assert.equal(decFirstWeek.json.events.length, 0);

    // 2. Future quarterly plan: Fri (5) Jan 01 .. Mar 31 2027
    const q1Plan = await fx.reqJson('/slots', 'POST', {
      studentName: 'Plano Trimestral Aluno',
      weekdays: [5],
      startTime: '10:00',
      priceCents: 9000,
      activeFrom: '2027-01-01',
      endsOn: '2027-03-31',
    });
    assert.equal(q1Plan.status, 201);
    const janWeek = await fx.reqJson('/range?start=2026-12-28&end=2027-01-03');
    assert.equal(janWeek.json.events.some((e: any) => e.sessionDate === '2027-01-01'), true);

    const marEndWeek = await fx.reqJson('/range?start=2027-03-22&end=2027-04-04');
    assert.equal(marEndWeek.json.events.some((e: any) => e.sessionDate === '2027-03-26'), true);
    assert.equal(marEndWeek.json.events.some((e: any) => e.sessionDate === '2027-04-02'), false);

    // 3. Extend quarterly plan to Apr 30 via student-schedule PUT
    const updated = await fx.reqJson('/student-schedule', 'PUT', {
      athleteId: null,
      studentName: 'Plano Trimestral Aluno',
      items: [{ slotId: q1Plan.json.slots[0].id, weekday: 5, startTime: '10:00' }],
      durationMinutes: 60,
      priceCents: 9000,
      activeFrom: '2027-01-01',
      endsOn: '2027-04-30',
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.slots[0].endsOn, '2027-04-30');

    const aprWeek = await fx.reqJson('/range?start=2027-03-29&end=2027-04-04');
    assert.equal(aprWeek.json.events.some((e: any) => e.sessionDate === '2027-04-02'), true);
  } finally {
    await fx.close();
  }
});

test('agenda financial-feed exposes closings, unclosed sessions, void updates, and enforces role/org scoping', async () => {
  const fx = await createAgendaFixture();
  try {
    const currentMonth = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
    const d1 = `${currentMonth}-02`;
    const d2 = `${currentMonth}-05`;

    const s1 = await fx.reqJson('/sessions', 'POST', {
      studentName: 'Aluno Presencial Feed',
      sessionDate: d1,
      startTime: '09:00',
      durationMinutes: 60,
      priceCents: 11000,
      status: 'completed',
    });
    const s2 = await fx.reqJson('/sessions', 'POST', {
      studentName: 'Aluno Presencial Feed',
      sessionDate: d2,
      startTime: '09:00',
      durationMinutes: 60,
      priceCents: 11000,
      status: 'completed',
    });
    assert.equal(s1.status, 201);
    assert.equal(s2.status, 201);

    // Before closing: both sessions appear in openSessions and totalOpenCents
    const beforeFeed = await fx.reqJson('/financial-feed');
    assert.equal(beforeFeed.status, 200);
    assert.equal(beforeFeed.json.closings.length, 0);
    assert.equal(beforeFeed.json.openSessions.length, 2);
    assert.equal(beforeFeed.json.totals.totalOpenCount, 2);
    assert.equal(beforeFeed.json.totals.totalOpenCents, 22000);
    assert.equal(beforeFeed.json.totals.currentMonthReceivedCents, 0);

    // Close 1 session paid in currentMonth
    const closed = await fx.reqJson('/close-month', 'POST', {
      month: currentMonth,
      studentKey: 'name:aluno presencial feed',
      studentName: 'Aluno Presencial Feed',
      sessionIds: [s1.json.session.id],
      amountCents: 11000,
      method: 'pix',
      paidOn: d1,
      note: 'Primeira aula fechada',
    });
    assert.equal(closed.status, 201);

    const midFeed = await fx.reqJson('/financial-feed');
    assert.equal(midFeed.status, 200);
    assert.equal(midFeed.json.closings.length, 1);
    assert.equal(midFeed.json.closings[0].sessionsCount, 1);
    assert.equal(midFeed.json.closings[0].amountCents, 11000);
    assert.deepEqual(midFeed.json.closings[0].sessionDates, [d1]);
    assert.equal(midFeed.json.openSessions.length, 1);
    assert.equal(midFeed.json.openSessions[0].id, s2.json.session.id);
    assert.equal(midFeed.json.totals.totalOpenCents, 11000);
    assert.equal(midFeed.json.totals.currentMonthReceivedCents, 11000);

    // Void closing -> returns to openSessions and currentMonthReceivedCents resets to 0
    const voided = await fx.reqJson(`/closings/${closed.json.closingId}/void`, 'POST', {});
    assert.equal(voided.status, 200);

    const afterVoidFeed = await fx.reqJson('/financial-feed');
    assert.equal(afterVoidFeed.status, 200);
    assert.equal(afterVoidFeed.json.closings.length, 0);
    assert.equal(afterVoidFeed.json.openSessions.length, 2);
    assert.equal(afterVoidFeed.json.totals.totalOpenCents, 22000);
    assert.equal(afterVoidFeed.json.totals.currentMonthReceivedCents, 0);

    // Athlete role cannot access financial-feed
    fx.setUser({ id: 'ath-1', role: 'athlete', organizationId: fx.orgA });
    const athRes = await fx.reqJson('/financial-feed');
    assert.equal(athRes.status, 403);

    // Another organization's coach cannot see orgA openSessions or closings
    fx.setUser({ id: 'coach-b', role: 'coach', organizationId: fx.orgB });
    const orgBRes = await fx.reqJson('/financial-feed');
    assert.equal(orgBRes.status, 200);
    assert.equal(orgBRes.json.closings.length, 0);
    assert.equal(orgBRes.json.openSessions.length, 0);
    assert.equal(orgBRes.json.totals.totalOpenCents, 0);
  } finally {
    await fx.close();
  }
});

test('agenda blocks duplicate classes, enforces start/end bounds across months, and deduplicates legacy twins', async () => {
  const fx = await createAgendaFixture();
  try {
    // 1. Invalid date range (endsOn < activeFrom) is rejected
    const badDates = await fx.reqJson('/slots', 'POST', {
      studentName: 'Silvia',
      weekdays: [1, 3],
      startTime: '09:00',
      durationMinutes: 60,
      priceCents: 10000,
      activeFrom: '2026-11-30',
      endsOn: '2026-11-01',
    });
    assert.equal(badDates.status, 400);

    // 2. Create bounded November plan for Silvia (Mon=1, Wed=3, Nov 1 .. Nov 30)
    const novPlan = await fx.reqJson('/slots', 'POST', {
      studentName: 'Silvia',
      weekdays: [1, 3],
      startTime: '09:00',
      durationMinutes: 60,
      priceCents: 10000,
      activeFrom: '2026-11-01',
      endsOn: '2026-11-30',
    });
    assert.equal(novPlan.status, 201);
    assert.equal(novPlan.json.slots.length, 2);

    // November has Silvia; December has zero Silvia occurrences
    const novEndWeek = await fx.reqJson('/range?start=2026-11-23&end=2026-12-06');
    const silviaNovDates = novEndWeek.json.events
      .filter((e: any) => e.studentName === 'Silvia')
      .map((e: any) => e.sessionDate);
    assert.deepEqual(silviaNovDates, ['2026-11-23', '2026-11-25', '2026-11-30']);

    // 3. Duplicate overlapping recurring slot (same student case-insensitive, overlapping date & time) -> 409
    const dupContinuous = await fx.reqJson('/slots', 'POST', {
      studentName: 'silvia',
      weekdays: [1],
      startTime: '09:30', // overlaps 09:00..10:00
      durationMinutes: 60,
      priceCents: 10000,
      activeFrom: '2026-11-15',
    });
    assert.equal(dupContinuous.status, 409);

    // 4. Adjacent non-overlapping period (December only) -> 201 allowed
    const decPlan = await fx.reqJson('/slots', 'POST', {
      studentName: 'Silvia',
      weekdays: [1],
      startTime: '09:00',
      durationMinutes: 60,
      priceCents: 10000,
      activeFrom: '2026-12-01',
      endsOn: '2026-12-31',
    });
    assert.equal(decPlan.status, 201);

    // 5. Same dates & weekday at non-overlapping time (18:00) -> 201 allowed
    const eveningPlan = await fx.reqJson('/slots', 'POST', {
      studentName: 'Silvia',
      weekdays: [1],
      startTime: '18:00',
      durationMinutes: 60,
      priceCents: 10000,
      activeFrom: '2026-11-01',
      endsOn: '2026-11-30',
    });
    assert.equal(eveningPlan.status, 201);

    // 6. Updating December plan via PUT /student-schedule to overlap November plan -> 409
    const conflictUpdate = await fx.reqJson('/student-schedule', 'PUT', {
      athleteId: null,
      studentName: 'Silvia',
      items: [{ slotId: decPlan.json.slots[0].id, weekday: 1, startTime: '09:00' }],
      durationMinutes: 60,
      priceCents: 10000,
      activeFrom: '2026-11-20',
      endsOn: '2026-12-31',
    });
    assert.equal(conflictUpdate.status, 409);

    // 7. One-off session colliding with active recurring slot on 2026-11-23 09:00 -> 409
    const dupOneOffOnSlot = await fx.reqJson('/sessions', 'POST', {
      studentName: 'Silvia',
      sessionDate: '2026-11-23',
      startTime: '09:00',
      durationMinutes: 60,
      priceCents: 10000,
    });
    assert.equal(dupOneOffOnSlot.status, 409);

    // 8. One-off session on free date (2026-11-24 11:00) -> 201, duplicate on same slot -> 409
    const freeOneOff = await fx.reqJson('/sessions', 'POST', {
      studentName: 'Silvia',
      sessionDate: '2026-11-24',
      startTime: '11:00',
      durationMinutes: 60,
      priceCents: 10000,
    });
    assert.equal(freeOneOff.status, 201);

    const dupOneOff = await fx.reqJson('/sessions', 'POST', {
      studentName: 'Silvia',
      sessionDate: '2026-11-24',
      startTime: '11:30',
      durationMinutes: 45,
      priceCents: 10000,
    });
    assert.equal(dupOneOff.status, 409);

    // 9. Rescheduling freeOneOff onto occupied 2026-11-23 09:00 -> 409
    const badMove = await fx.reqJson('/mark', 'POST', {
      sessionId: freeOneOff.json.session.id,
      sessionDate: '2026-11-24',
      newSessionDate: '2026-11-23',
      startTime: '09:00',
      status: 'scheduled',
    });
    assert.equal(badMove.status, 409);

    // 10. DELETE /slots/:id hard-deletes unrecorded slot, and archives safely when slot has recorded history
    const delUnrecorded = await fx.reqJson(`/slots/${eveningPlan.json.slots[0].id}`, 'DELETE');
    assert.equal(delUnrecorded.status, 200);
    assert.equal(delUnrecorded.json.deleted, true);
    assert.equal(delUnrecorded.json.archived, false);

    const markDec = await fx.reqJson('/mark', 'POST', {
      slotId: decPlan.json.slots[0].id,
      sessionDate: '2026-12-07',
      status: 'completed',
    });
    assert.equal(markDec.status, 200);

    const delRecorded = await fx.reqJson(`/slots/${decPlan.json.slots[0].id}`, 'DELETE');
    assert.equal(delRecorded.status, 200);
    assert.equal(delRecorded.json.deleted, false);
    assert.equal(delRecorded.json.archived, true);

    // 11. Legacy duplicate slots inserted directly in DB get deduplicated cleanly in range view while recorded session remains
    await fx.db.query(
      `INSERT INTO lb_agenda.slots(id, organization_id, athlete_id, student_name, weekday, start_time, duration_minutes, price_cents, color, note, active_from, archived_on, created_by)
       VALUES('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', $1, NULL, 'Silvia', 1, '09:00', 60, 10000, 'emerald', '', '2026-11-01'::date, NULL, 'coach-a')`,
      [fx.orgA]
    );
    const dedupCheck = await fx.reqJson('/range?start=2026-11-23&end=2026-11-29');
    const silviaMonMorning = dedupCheck.json.events.filter(
      (e: any) => e.studentName === 'Silvia' && e.sessionDate === '2026-11-23' && e.startTime === '09:00'
    );
    assert.equal(silviaMonMorning.length, 1);

    const decRecordedCheck = await fx.reqJson('/range?start=2026-12-07&end=2026-12-13');
    const recordedOn7 = decRecordedCheck.json.events.filter(
      (e: any) => e.studentName === 'Silvia' && e.sessionDate === '2026-12-07' && e.status === 'completed'
    );
    assert.equal(recordedOn7.length, 1);
  } finally {
    await fx.close();
  }
});

test('bounded November plan does not spill into December, pause preserves end date, and mismatched identity duplicates are blocked and deduplicated', async () => {
  const fx = await createAgendaFixture();
  try {
    await fx.db.query(
      `INSERT INTO public.athletes(id, name, modality)
       VALUES ('ath-andreia-1', 'Andreia Garcia', 'Personal'), ('ath-andreia-2', 'Andréia  Garcia', 'Personal')`
    );
    await fx.db.query(
      `INSERT INTO lb_accounts.athlete_scopes(athlete_id, organization_id)
       VALUES ('ath-andreia-1', $1), ('ath-andreia-2', $1)`,
      [fx.orgA]
    );

    // 1. Existing continuous December plan for Andreia Garcia (Mon/Wed/Fri 11:30 from 2026-12-01)
    const decPlan = await fx.reqJson('/slots', 'POST', {
      athleteId: 'ath-andreia-1',
      studentName: 'Andreia Garcia',
      weekdays: [1, 3, 5],
      startTime: '11:30',
      durationMinutes: 60,
      priceCents: 9000,
      activeFrom: '2026-12-01',
    });
    assert.equal(decPlan.status, 201);
    assert.equal(decPlan.json.slots.length, 3);

    // 2. Bounded November plan (02/11/2026 to 30/11/2026) -> 201 and does not spill into December
    const novPlan = await fx.reqJson('/slots', 'POST', {
      athleteId: 'ath-andreia-1',
      studentName: 'Andreia Garcia',
      weekdays: [1, 3, 5],
      startTime: '11:30',
      durationMinutes: 60,
      priceCents: 9000,
      activeFrom: '2026-11-02',
      endsOn: '2026-11-30',
    });
    assert.equal(novPlan.status, 201);
    assert.equal(novPlan.json.slots.length, 3);

    const decAfterNov = await fx.reqJson('/range?start=2026-12-01&end=2026-12-31');
    const decWed02 = decAfterNov.json.events.filter(
      (e: any) => e.sessionDate === '2026-12-02' && e.startTime === '11:30'
    );
    assert.equal(decWed02.length, 1);

    // 3. Attempting to create overlapping slot with different athleteId + accent/double-space name -> 409
    const dupAccentOverlap = await fx.reqJson('/slots', 'POST', {
      athleteId: 'ath-andreia-2',
      studentName: 'Andréia  Garcia',
      weekdays: [3],
      startTime: '11:30',
      durationMinutes: 60,
      priceCents: 9000,
      activeFrom: '2026-11-10',
      endsOn: '2026-12-10',
    });
    assert.equal(dupAccentOverlap.status, 409);

    // 4. Temporary pause on bounded November slot must preserve archived_on (2026-12-01 -> endsOn 2026-11-30)
    const novWedSlot = novPlan.json.slots.find((s: any) => s.weekday === 3);
    assert.ok(novWedSlot);
    const pauseRes = await fx.reqJson('/unlink', 'POST', {
      slotId: novWedSlot.id,
      mode: 'temporary',
      pausedFrom: '2026-11-18',
      pausedUntil: '2026-11-22',
    });
    assert.equal(pauseRes.status, 200);

    const novSlotRow = await fx.db.query(
      `SELECT to_char(archived_on, 'YYYY-MM-DD') AS archived_on FROM lb_agenda.slots WHERE id = $1`,
      [novWedSlot.id]
    );
    assert.equal((novSlotRow.rows[0] as any).archived_on, '2026-12-01');

    const decAfterPause = await fx.reqJson('/range?start=2026-12-01&end=2026-12-07');
    const decWed02AfterPause = decAfterPause.json.events.filter(
      (e: any) => e.sessionDate === '2026-12-02' && e.startTime === '11:30'
    );
    assert.equal(decWed02AfterPause.length, 1);

    // 5. Legacy duplicate slot inserted in DB with mismatched athlete_id + accented/double-space name
    const decWedSlot = decPlan.json.slots.find((s: any) => s.weekday === 3);
    assert.ok(decWedSlot);
    const markMissed = await fx.reqJson('/mark', 'POST', {
      slotId: decWedSlot.id,
      sessionDate: '2026-12-02',
      status: 'missed',
      absenceActor: 'student',
      reason: 'Desmarcou em cima da hora',
    });
    assert.equal(markMissed.status, 200);

    await fx.db.query(
      `INSERT INTO lb_agenda.slots(id, organization_id, athlete_id, student_name, weekday, start_time, duration_minutes, price_cents, color, note, active_from, archived_on, created_by)
       VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', $1, 'ath-andreia-2', 'Andréia  Garcia', 3, '11:30', 60, 9000, 'emerald', '', '2026-12-01'::date, NULL, 'coach-a')`,
      [fx.orgA]
    );

    const decDedup = await fx.reqJson('/range?start=2026-12-01&end=2026-12-07');
    const dec02Events = decDedup.json.events.filter(
      (e: any) => e.sessionDate === '2026-12-02' && e.startTime === '11:30'
    );
    assert.equal(dec02Events.length, 1);
    assert.equal(dec02Events[0].status, 'missed');
  } finally {
    await fx.close();
  }
});

test('temporary student pause hides all slots regardless of athleteId/name mismatch, clears unrecorded scheduled one-offs, suppresses paused duplicate twins, and resumes after pausedUntil', async () => {
  const fx = await createAgendaFixture();
  try {
    await fx.db.query(
      `INSERT INTO public.athletes(id, name, modality) VALUES ('ath-pietro', 'Pietro zaniratto', 'Personal')`
    );
    await fx.db.query(
      `INSERT INTO lb_accounts.athlete_scopes(athlete_id, organization_id) VALUES ('ath-pietro', $1)`,
      [fx.orgA]
    );

    // Slot 1 linked with athleteId (Thu 17:00)
    const s1 = await fx.reqJson('/slots', 'POST', {
      athleteId: 'ath-pietro',
      studentName: 'Pietro zaniratto',
      weekdays: [4],
      startTime: '17:00',
      durationMinutes: 60,
      priceCents: 9000,
      activeFrom: '2026-12-01',
    });
    assert.equal(s1.status, 201);

    // Slot 2 without athleteId and with extra space/casing (Tue 17:00) inserted directly to simulate legacy mixed record
    await fx.db.query(
      `INSERT INTO lb_agenda.slots(id, organization_id, athlete_id, student_name, weekday, start_time, duration_minutes, price_cents, color, note, active_from, archived_on, created_by)
       VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc', $1, NULL, 'Pietro  Zaniratto', 2, '17:00', 60, 9000, 'emerald', '', '2026-12-01'::date, NULL, 'coach-a')`,
      [fx.orgA]
    );

    // One-off/rescheduled scheduled class inside vacation window (2026-12-30)
    const extra = await fx.reqJson('/sessions', 'POST', {
      athleteId: 'ath-pietro',
      studentName: 'Pietro zaniratto',
      sessionDate: '2026-12-30',
      startTime: '10:00',
      durationMinutes: 60,
      priceCents: 9000,
    });
    assert.equal(extra.status, 201);

    // Completed class before pause (2026-12-24) must stay visible
    const beforeDone = await fx.reqJson('/mark', 'POST', {
      slotId: s1.json.slots[0].id,
      sessionDate: '2026-12-24',
      status: 'completed',
    });
    assert.equal(beforeDone.status, 200);

    // Pause student from 2026-12-26 to 2027-01-15
    const pause = await fx.reqJson('/unlink', 'POST', {
      mode: 'temporary',
      scopeType: 'student',
      athleteId: 'ath-pietro',
      studentName: 'Pietro zaniratto',
      pausedFrom: '2026-12-26',
      pausedUntil: '2027-01-15',
      reason: 'Viagem / Férias',
    });
    assert.equal(pause.status, 200);
    assert.equal(pause.json.updatedCount, 2);
    assert.equal(pause.json.removedScheduledCount, 1);

    // Also simulate a legacy unpaused duplicate twin on Thu 17:00
    await fx.db.query(
      `INSERT INTO lb_agenda.slots(id, organization_id, athlete_id, student_name, weekday, start_time, duration_minutes, price_cents, color, note, active_from, archived_on, created_by)
       VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd', $1, NULL, 'Pietro  Zaniratto', 4, '17:00', 60, 9000, 'emerald', '', '2026-12-01'::date, NULL, 'coach-a')`,
      [fx.orgA]
    );

    const duringPause = await fx.reqJson('/range?start=2026-12-20&end=2027-01-24');
    assert.equal(duringPause.status, 200);

    const pietroDuring = duringPause.json.events.filter(
      (e: any) => e.sessionDate >= '2026-12-26' && e.sessionDate <= '2027-01-15'
    );
    assert.equal(pietroDuring.length, 0);

    const completedBefore = duringPause.json.events.filter(
      (e: any) => e.sessionDate === '2026-12-24' && e.status === 'completed'
    );
    assert.equal(completedBefore.length, 1);

    // After pausedUntil (2027-01-19 Tue and 2027-01-21 Thu), classes return automatically
    const afterPause = duringPause.json.events.filter(
      (e: any) => e.sessionDate >= '2027-01-16'
    );
    assert.ok(afterPause.some((e: any) => e.sessionDate === '2027-01-19'));
    assert.ok(afterPause.some((e: any) => e.sessionDate === '2027-01-21'));
  } finally {
    await fx.close();
  }
});




