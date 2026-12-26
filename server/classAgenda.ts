import { Router, RequestHandler } from 'express';
import type { Pool } from 'pg';
import { randomUUID } from 'node:crypto';

const VALID_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_MONTH_RE = /^\d{4}-\d{2}$/;
const VALID_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const VALID_UUID_RE = /^[a-f0-9-]{36}$/i;
const VALID_COLORS = new Set(['emerald', 'blue', 'amber', 'violet', 'rose', 'cyan']);
const VALID_STATUSES = new Set(['scheduled', 'completed', 'missed', 'cancelled']);
const VALID_METHODS = new Set(['pix', 'cash', 'transfer', 'card', 'payment_link', 'courtesy']);

const AGENDA_DDL_STATEMENTS = [
  `CREATE SCHEMA IF NOT EXISTS lb_agenda`,
  `CREATE TABLE IF NOT EXISTS lb_agenda.slots (
    id uuid PRIMARY KEY,
    organization_id text NOT NULL,
    athlete_id text,
    student_name text NOT NULL,
    weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
    start_time text NOT NULL,
    duration_minutes integer NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 15 AND 480),
    price_cents integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
    color text NOT NULL DEFAULT 'emerald',
    note text NOT NULL DEFAULT '',
    active_from date NOT NULL,
    archived_on date,
    paused_from date,
    paused_until date,
    pause_reason text NOT NULL DEFAULT '',
    created_by text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE lb_agenda.slots ADD COLUMN IF NOT EXISTS paused_from date`,
  `ALTER TABLE lb_agenda.slots ADD COLUMN IF NOT EXISTS paused_until date`,
  `ALTER TABLE lb_agenda.slots ADD COLUMN IF NOT EXISTS pause_reason text NOT NULL DEFAULT ''`,
  `CREATE INDEX IF NOT EXISTS idx_lb_agenda_slots_org ON lb_agenda.slots(organization_id, weekday)`,
  `CREATE TABLE IF NOT EXISTS lb_agenda.sessions (
    id uuid PRIMARY KEY,
    organization_id text NOT NULL,
    slot_id uuid REFERENCES lb_agenda.slots(id) ON DELETE SET NULL,
    athlete_id text,
    student_name text NOT NULL,
    session_date date NOT NULL,
    start_time text NOT NULL,
    duration_minutes integer NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 15 AND 480),
    price_cents integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
    color text NOT NULL DEFAULT 'emerald',
    status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','completed','missed','cancelled')),
    note text NOT NULL DEFAULT '',
    absence_actor text NOT NULL DEFAULT '',
    absence_reason text NOT NULL DEFAULT '',
    closing_id uuid,
    updated_by text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE lb_agenda.sessions ADD COLUMN IF NOT EXISTS absence_actor text NOT NULL DEFAULT ''`,
  `ALTER TABLE lb_agenda.sessions ADD COLUMN IF NOT EXISTS absence_reason text NOT NULL DEFAULT ''`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_lb_agenda_sessions_slot_date ON lb_agenda.sessions(slot_id, session_date) WHERE slot_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_lb_agenda_sessions_org_date ON lb_agenda.sessions(organization_id, session_date)`,
  `CREATE TABLE IF NOT EXISTS lb_agenda.closings (
    id uuid PRIMARY KEY,
    organization_id text NOT NULL,
    month text NOT NULL,
    student_key text NOT NULL,
    athlete_id text,
    student_name text NOT NULL,
    sessions_count integer NOT NULL CHECK (sessions_count >= 0),
    amount_cents integer NOT NULL CHECK (amount_cents >= 0),
    method text NOT NULL DEFAULT 'pix',
    paid_on date NOT NULL,
    note text NOT NULL DEFAULT '',
    voided_at timestamptz,
    created_by text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_lb_agenda_closings_org_month ON lb_agenda.closings(organization_id, month)`,
  `ALTER TABLE lb_agenda.slots ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE lb_agenda.sessions ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE lb_agenda.closings ENABLE ROW LEVEL SECURITY`,
];

const AGENDA_REVOKE_STATEMENTS = [
  `REVOKE ALL ON SCHEMA lb_agenda FROM PUBLIC, anon, authenticated`,
  `REVOKE ALL ON ALL TABLES IN SCHEMA lb_agenda FROM PUBLIC, anon, authenticated`,
];

let agendaSchemaInitialized = false;
let agendaSchemaPromise: Promise<void> | null = null;

export async function ensureAgendaSchema(pool: { query: (sql: string, params?: any[]) => Promise<any> }): Promise<void> {
  if (agendaSchemaInitialized) return;
  if (!agendaSchemaPromise) {
    agendaSchemaPromise = (async () => {
      for (const stmt of AGENDA_DDL_STATEMENTS) {
        await pool.query(stmt);
      }
      for (const stmt of AGENDA_REVOKE_STATEMENTS) {
        try {
          await pool.query(stmt);
        } catch {
          // Ignore if anon/authenticated roles are absent in minimal test databases.
        }
      }
      agendaSchemaInitialized = true;
    })().catch((err) => {
      agendaSchemaPromise = null;
      throw err;
    });
  }
  return agendaSchemaPromise;
}

export function resetAgendaSchemaCache(): void {
  agendaSchemaInitialized = false;
  agendaSchemaPromise = null;
}

export function isValidIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !VALID_DATE_RE.test(s)) return false;
  const parsed = Date.parse(`${s}T12:00:00Z`);
  if (!Number.isFinite(parsed)) return false;
  return new Date(parsed).toISOString().slice(0, 10) === s;
}

export function isValidMonth(s: unknown): s is string {
  if (typeof s !== 'string' || !VALID_MONTH_RE.test(s)) return false;
  const [, mm] = s.split('-').map(Number);
  return mm >= 1 && mm <= 12;
}

export function weekdayFromIso(iso: string): number {
  return new Date(`${iso}T12:00:00Z`).getUTCDay();
}

export function addDaysIso(iso: string, delta: number): string {
  const dt = new Date(`${iso}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

export function monthBounds(ym: string): { start: string; end: string } {
  const [y, m] = ym.split('-').map(Number);
  const start = `${ym}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${ym}-${String(lastDay).padStart(2, '0')}`;
  return { start, end };
}

export function todaySaoPaulo(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}

export function makeStudentKey(athleteId?: string | null, studentName?: string): string {
  if (athleteId && athleteId.trim()) return `athlete:${athleteId.trim()}`;
  return `name:${String(studentName || '').trim().toLocaleLowerCase('pt-BR')}`;
}

const WEEKDAY_NAMES_PT = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

function formatBrIso(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function timeToMinutes(hhmm: string): number {
  const [hh, mm] = String(hhmm || '00:00').split(':').map(Number);
  return (Number.isFinite(hh) ? hh : 0) * 60 + (Number.isFinite(mm) ? mm : 0);
}

function timesOverlap(startA: string, durA: number, startB: string, durB: number): boolean {
  const a0 = timeToMinutes(startA);
  const a1 = a0 + Math.max(15, Number(durA) || 60);
  const b0 = timeToMinutes(startB);
  const b1 = b0 + Math.max(15, Number(durB) || 60);
  return a0 < b1 && b0 < a1;
}

function rangesOverlap(startA: string, endExclA: string | null, startB: string, endExclB: string | null): boolean {
  return (endExclA === null || startB < endExclA) && (endExclB === null || startA < endExclB);
}

function normalizeStudentNameForMatch(name: unknown): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('pt-BR');
}

function sameStudentIdentity(
  athleteIdA: string | null | undefined,
  nameA: string,
  athleteIdB: string | null | undefined,
  nameB: string
): boolean {
  const aId = athleteIdA ? String(athleteIdA).trim() : '';
  const bId = athleteIdB ? String(athleteIdB).trim() : '';
  if (aId && bId && aId === bId) return true;
  const normA = normalizeStudentNameForMatch(nameA);
  const normB = normalizeStudentNameForMatch(nameB);
  return Boolean(normA && normB && normA === normB);
}

function resolveScope(req: any) {
  const organizationId = req.account?.organization_id || req.user?.organizationId;
  const role = req.account?.role || req.user?.role;
  const userId = req.account?.user_id || req.user?.id;
  const supervision = req.user?.supervision === true;
  if (!organizationId || !userId || role !== 'coach') return null;
  return { organizationId: String(organizationId), userId: String(userId), supervision };
}

function isoFromDbDate(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val.slice(0, 10);
  if (val instanceof Date) {
    return `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}-${String(val.getDate()).padStart(2, '0')}`;
  }
  return new Date(String(val)).toISOString().slice(0, 10);
}

function normalizeSlotRow(r: any) {
  const archivedOn = r.archived_on ? isoFromDbDate(r.archived_on) : null;
  return {
    id: r.id,
    athleteId: r.athlete_id || null,
    studentName: r.student_name,
    weekday: Number(r.weekday),
    startTime: r.start_time,
    durationMinutes: Number(r.duration_minutes || 60),
    priceCents: Number(r.price_cents || 0),
    color: r.color || 'emerald',
    note: r.note || '',
    activeFrom: isoFromDbDate(r.active_from),
    archivedOn,
    endsOn: archivedOn ? addDaysIso(archivedOn, -1) : null,
    pausedFrom: r.paused_from ? isoFromDbDate(r.paused_from) : null,
    pausedUntil: r.paused_until ? isoFromDbDate(r.paused_until) : null,
    pauseReason: r.pause_reason || '',
  };
}

function normalizeSessionRow(r: any) {
  const sessionDate = isoFromDbDate(r.session_date);
  return {
    id: r.id,
    virtualKey: r.slot_id ? `${r.slot_id}:${sessionDate}` : r.id,
    slotId: r.slot_id || null,
    athleteId: r.athlete_id || null,
    studentName: r.student_name,
    sessionDate,
    startTime: r.start_time,
    durationMinutes: Number(r.duration_minutes || 60),
    priceCents: Number(r.price_cents || 0),
    color: r.color || 'emerald',
    status: r.status as 'scheduled' | 'completed' | 'missed' | 'cancelled',
    note: r.note || '',
    absenceActor: (r.absence_actor || '') as '' | 'student' | 'coach',
    absenceReason: r.absence_reason || '',
    closingId: r.closing_id || null,
    isRecurring: Boolean(r.slot_id),
  };
}

function materializeRange(
  start: string,
  end: string,
  slots: ReturnType<typeof normalizeSlotRow>[],
  sessions: ReturnType<typeof normalizeSessionRow>[]
) {
  const bySlotAndDate = new Map<string, ReturnType<typeof normalizeSessionRow>>();
  const oneOffs: ReturnType<typeof normalizeSessionRow>[] = [];
  const emittedKeys = new Set<string>();

  for (const s of sessions) {
    if (s.slotId) {
      bySlotAndDate.set(`${s.slotId}:${s.sessionDate}`, s);
    } else if (s.status !== 'cancelled') {
      oneOffs.push(s);
    }
  }

  const events: Array<{
    id: string | null;
    virtualKey: string;
    slotId: string | null;
    athleteId: string | null;
    studentName: string;
    sessionDate: string;
    startTime: string;
    durationMinutes: number;
    priceCents: number;
    color: string;
    status: 'scheduled' | 'completed' | 'missed' | 'cancelled';
    note: string;
    absenceActor: '' | 'student' | 'coach';
    absenceReason: string;
    closingId: string | null;
    isRecurring: boolean;
  }> = [...oneOffs];

  let cursor = start;
  while (cursor <= end) {
    const wd = weekdayFromIso(cursor);
    for (const slot of slots) {
      if (slot.weekday !== wd) continue;
      if (cursor < slot.activeFrom) continue;

      const key = `${slot.id}:${cursor}`;
      const existing = bySlotAndDate.get(key);
      const hasRecordedOutcome = Boolean(
        existing && (existing.status === 'completed' || existing.status === 'missed' || existing.closingId)
      );

      if (slot.archivedOn && cursor >= slot.archivedOn) {
        if (hasRecordedOutcome && existing) {
          events.push(existing);
          emittedKeys.add(key);
        }
        continue;
      }

      if (slot.pausedFrom && slot.pausedUntil && cursor >= slot.pausedFrom && cursor <= slot.pausedUntil) {
        if (hasRecordedOutcome && existing) {
          events.push(existing);
          emittedKeys.add(key);
        }
        continue;
      }

      // Also suppress unrecorded scheduled occurrence if a duplicate slot for the exact same student, weekday, and overlapping time is paused on this date
      const coveredByPausedTwin = slots.some(
        (other) =>
          other.id !== slot.id &&
          other.weekday === wd &&
          cursor >= other.activeFrom &&
          (!other.archivedOn || cursor < other.archivedOn) &&
          other.pausedFrom &&
          other.pausedUntil &&
          cursor >= other.pausedFrom &&
          cursor <= other.pausedUntil &&
          sameStudentIdentity(other.athleteId, other.studentName, slot.athleteId, slot.studentName) &&
          timesOverlap(other.startTime, other.durationMinutes, slot.startTime, slot.durationMinutes)
      );
      if (coveredByPausedTwin) {
        if (hasRecordedOutcome && existing) {
          events.push(existing);
          emittedKeys.add(key);
        }
        continue;
      }

      if (existing) {
        if (existing.status !== 'cancelled') {
          events.push(existing);
        }
        emittedKeys.add(key);
      } else {
        events.push({
          id: null,
          virtualKey: key,
          slotId: slot.id,
          athleteId: slot.athleteId,
          studentName: slot.studentName,
          sessionDate: cursor,
          startTime: slot.startTime,
          durationMinutes: slot.durationMinutes,
          priceCents: slot.priceCents,
          color: slot.color,
          status: 'scheduled',
          note: slot.note,
          absenceActor: '',
          absenceReason: '',
          closingId: null,
          isRecurring: true,
        });
        emittedKeys.add(key);
      }
    }
    cursor = addDaysIso(cursor, 1);
  }

  // Ensure recorded outcomes (completed/missed/closed) on slots archived before range start stay visible
  for (const s of sessions) {
    if (!s.slotId) continue;
    const key = `${s.slotId}:${s.sessionDate}`;
    if (emittedKeys.has(key)) continue;
    if (s.status === 'completed' || s.status === 'missed' || s.closingId) {
      events.push(s);
      emittedKeys.add(key);
    }
  }

  // Deduplicate unrecorded scheduled twins (e.g., from legacy duplicate slots or slot+oneOff on exact same student/date/time)
  // while preserving every recorded/completed/missed/closed session.
  const deduped: typeof events = [];
  const recordedFirst = [...events].sort((a, b) => {
    const score = (ev: typeof a) =>
      (ev.status === 'completed' || ev.status === 'missed' || ev.closingId ? 4 : 0) +
      (ev.id ? 2 : 0) +
      (!ev.isRecurring ? 1 : 0);
    return score(b) - score(a);
  });

  for (const ev of recordedFirst) {
    const isRecorded = ev.status === 'completed' || ev.status === 'missed' || Boolean(ev.closingId);
    if (isRecorded) {
      deduped.push(ev);
      continue;
    }
    const hasExistingSameSlotTime = deduped.some(
      (kept) =>
        kept.sessionDate === ev.sessionDate &&
        sameStudentIdentity(kept.athleteId, kept.studentName, ev.athleteId, ev.studentName) &&
        timesOverlap(kept.startTime, kept.durationMinutes, ev.startTime, ev.durationMinutes)
    );
    if (!hasExistingSameSlotTime) {
      deduped.push(ev);
    }
  }

  deduped.sort((a, b) => {
    if (a.sessionDate !== b.sessionDate) return a.sessionDate.localeCompare(b.sessionDate);
    if (a.startTime !== b.startTime) return a.startTime.localeCompare(b.startTime);
    return a.studentName.localeCompare(b.studentName, 'pt-BR');
  });

  return deduped;
}

export function classAgendaRouter(pool: Pool, authenticate: RequestHandler) {
  const router = Router();
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  router.use(authenticate);

  // Ensure schema on first agenda call
  router.use(async (_req, res, next) => {
    try {
      await ensureAgendaSchema(pool);
      next();
    } catch (err: any) {
      console.error('[Agenda] schema init:', err?.message || err);
      res.status(503).json({ error: 'Agenda temporariamente indisponível.' });
    }
  });

  // GET /api/agenda/range?start=YYYY-MM-DD&end=YYYY-MM-DD
  router.get('/range', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope) return res.status(403).json({ error: 'Acesso exclusivo do treinador.' });

    const today = todaySaoPaulo();
    const start = isValidIsoDate(req.query.start) ? req.query.start : addDaysIso(today, -weekdayFromIso(today));
    const end = isValidIsoDate(req.query.end) ? req.query.end : addDaysIso(start, 6);
    if (end < start) return res.status(400).json({ error: 'Intervalo de datas inválido.' });
    const diffDays = Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86400000);
    if (diffDays > 45) return res.status(400).json({ error: 'Consulte no máximo 45 dias por vez.' });

    try {
      const [slotsRes, sessionsRes, athletesRes, customStudentsRes] = await Promise.all([
        pool.query(
          `SELECT * FROM lb_agenda.slots
           WHERE organization_id = $1
           ORDER BY weekday ASC, start_time ASC, student_name ASC`,
          [scope.organizationId]
        ),
        pool.query(
          `SELECT * FROM lb_agenda.sessions
           WHERE organization_id = $1 AND session_date BETWEEN $2::date AND $3::date
           ORDER BY session_date ASC, start_time ASC`,
          [scope.organizationId, start, end]
        ),
        pool.query(
          `SELECT a.id, a.name, a.modality
           FROM public.athletes a
           JOIN lb_accounts.athlete_scopes s ON s.athlete_id = a.id
           WHERE s.organization_id = $1
             AND NOT EXISTS (SELECT 1 FROM lb_accounts.athlete_archives ar WHERE ar.athlete_id = a.id)
           ORDER BY a.name ASC`,
          [scope.organizationId]
        ).catch(() => ({ rows: [] })),
        pool.query(
          `SELECT DISTINCT student_name, athlete_id, MAX(price_cents)::integer AS last_price_cents
           FROM (
             SELECT student_name, athlete_id, price_cents FROM lb_agenda.slots WHERE organization_id = $1
             UNION ALL
             SELECT student_name, athlete_id, price_cents FROM lb_agenda.sessions WHERE organization_id = $1
           ) t
           GROUP BY student_name, athlete_id`,
          [scope.organizationId]
        ),
      ]);

      const allSlots = slotsRes.rows.map(normalizeSlotRow);
      const slots = allSlots.filter((s) => s.activeFrom <= end && (!s.archivedOn || s.archivedOn > start));
      const sessions = sessionsRes.rows.map(normalizeSessionRow);
      const events = materializeRange(start, end, slots, sessions);

      const priceMap = new Map<string, number>();
      const extraStudents: Array<{ athleteId: string | null; name: string; defaultPriceCents: number; isAthlete: boolean }> = [];
      const seenKeys = new Set<string>();

      for (const row of customStudentsRes.rows) {
        const key = makeStudentKey(row.athlete_id, row.student_name);
        priceMap.set(key, Number(row.last_price_cents || 0));
      }

      const students: Array<{ athleteId: string | null; name: string; modality?: string; defaultPriceCents: number; isAthlete: boolean }> = [];
      for (const a of athletesRes.rows) {
        const key = makeStudentKey(a.id, a.name);
        seenKeys.add(key);
        students.push({
          athleteId: a.id,
          name: a.name,
          modality: a.modality || '',
          defaultPriceCents: priceMap.get(key) || 0,
          isAthlete: true,
        });
      }
      for (const row of customStudentsRes.rows) {
        const key = makeStudentKey(row.athlete_id, row.student_name);
        if (!seenKeys.has(key) && row.student_name) {
          seenKeys.add(key);
          extraStudents.push({
            athleteId: row.athlete_id || null,
            name: row.student_name,
            defaultPriceCents: Number(row.last_price_cents || 0),
            isAthlete: Boolean(row.athlete_id),
          });
        }
      }
      students.push(...extraStudents);
      students.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

      res.json({ today, start, end, events, slots, allSlots, students });
    } catch (err: any) {
      console.error('[Agenda] range error:', err?.message || err);
      res.status(503).json({ error: 'Não foi possível carregar a agenda.' });
    }
  });

  // POST /api/agenda/slots — add recurring weekly slot(s) for 1+ weekdays
  router.post('/slots', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope || scope.supervision) return res.status(403).json({ error: 'Sem permissão para alterar a agenda.' });

    const { athleteId, studentName, weekdays, startTime, durationMinutes = 60, priceCents = 0, color = 'emerald', note = '', activeFrom, endsOn } = req.body || {};
    const cleanName = typeof studentName === 'string' ? studentName.trim() : '';
    if (!cleanName || cleanName.length > 150) return res.status(400).json({ error: 'Informe o nome do aluno.' });
    if (!Array.isArray(weekdays) || weekdays.length === 0 || weekdays.length > 7) {
      return res.status(400).json({ error: 'Selecione ao menos um dia da semana.' });
    }
    const cleanWeekdays = [...new Set(weekdays.map(Number))];
    if (cleanWeekdays.some(w => !Number.isInteger(w) || w < 0 || w > 6)) {
      return res.status(400).json({ error: 'Dia da semana inválido.' });
    }
    if (typeof startTime !== 'string' || !VALID_TIME_RE.test(startTime)) {
      return res.status(400).json({ error: 'Informe o horário no formato HH:MM.' });
    }
    const dur = Number(durationMinutes);
    if (!Number.isInteger(dur) || dur < 15 || dur > 480) {
      return res.status(400).json({ error: 'Duração deve estar entre 15 e 480 minutos.' });
    }
    const price = Number(priceCents);
    if (!Number.isSafeInteger(price) || price < 0 || price > 100000000) {
      return res.status(400).json({ error: 'Valor por aula inválido.' });
    }
    if (activeFrom !== undefined && activeFrom !== null && activeFrom !== '' && !isValidIsoDate(activeFrom)) {
      return res.status(400).json({ error: 'Data de início inválida.' });
    }
    if (endsOn !== undefined && endsOn !== null && endsOn !== '' && !isValidIsoDate(endsOn)) {
      return res.status(400).json({ error: 'Data de término inválida.' });
    }
    const cleanColor = typeof color === 'string' && VALID_COLORS.has(color) ? color : 'emerald';
    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 500) : '';
    const startFrom = isValidIsoDate(activeFrom) ? activeFrom : todaySaoPaulo();
    const cleanEndsOn = isValidIsoDate(endsOn) ? endsOn : null;
    if (cleanEndsOn && cleanEndsOn < startFrom) {
      return res.status(400).json({ error: 'A data de término deve ser igual ou posterior à data de início.' });
    }
    const archivedOnDate = cleanEndsOn ? addDaysIso(cleanEndsOn, 1) : null;
    const cleanAthleteId = typeof athleteId === 'string' && athleteId.trim() ? athleteId.trim() : null;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (cleanAthleteId) {
        const own = await client.query(
          `SELECT 1 FROM lb_accounts.athlete_scopes WHERE organization_id = $1 AND athlete_id = $2`,
          [scope.organizationId, cleanAthleteId]
        );
        if (!own.rows.length) {
          await client.query('ROLLBACK');
          return res.status(403).json({ error: 'Aluno não pertence à sua organização.' });
        }
      }
      const existingSlotsRes = await client.query(
        `SELECT * FROM lb_agenda.slots
         WHERE organization_id = $1
           AND weekday = ANY($2::smallint[])
         FOR UPDATE`,
        [scope.organizationId, cleanWeekdays]
      );

      for (const wd of cleanWeekdays) {
        const conflict = existingSlotsRes.rows.map(normalizeSlotRow).find((ex) => {
          if (ex.weekday !== wd) return false;
          if (!sameStudentIdentity(ex.athleteId, ex.studentName, cleanAthleteId, cleanName)) return false;
          if (!rangesOverlap(ex.activeFrom, ex.archivedOn, startFrom, archivedOnDate)) return false;
          return timesOverlap(ex.startTime, ex.durationMinutes, startTime, dur);
        });
        if (conflict) {
          await client.query('ROLLBACK');
          const periodDesc = conflict.endsOn
            ? `${formatBrIso(conflict.activeFrom)} até ${formatBrIso(conflict.endsOn)}`
            : `a partir de ${formatBrIso(conflict.activeFrom)} sem término`;
          return res.status(409).json({
            error: `Já existe horário fixo para ${cleanName} na ${WEEKDAY_NAMES_PT[wd]} às ${conflict.startTime} (${periodDesc}). Edite o horário existente em vez de duplicar.`,
          });
        }
      }

      const created: any[] = [];
      for (const wd of cleanWeekdays) {
        const id = randomUUID();
        const r = await client.query(
          `INSERT INTO lb_agenda.slots(id, organization_id, athlete_id, student_name, weekday, start_time, duration_minutes, price_cents, color, note, active_from, archived_on, created_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12::date,$13) RETURNING *`,
          [id, scope.organizationId, cleanAthleteId, cleanName, wd, startTime, dur, price, cleanColor, cleanNote, startFrom, archivedOnDate, scope.userId]
        );
        created.push(normalizeSlotRow(r.rows[0]));
      }
      await client.query('COMMIT');
      res.status(201).json({ slots: created });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[Agenda] create slots:', err?.message || err);
      res.status(503).json({ error: 'Não foi possível salvar os horários fixos.' });
    } finally {
      client.release();
    }
  });

  // PATCH /api/agenda/slots/:id
  router.patch('/slots/:id', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope || scope.supervision) return res.status(403).json({ error: 'Sem permissão para alterar a agenda.' });
    if (!VALID_UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Horário inválido.' });

    const { studentName, startTime, durationMinutes, priceCents, color, note, weekday } = req.body || {};
    const fields: string[] = [];
    const params: any[] = [req.params.id, scope.organizationId];
    const push = (col: string, val: any, cast = '') => {
      params.push(val);
      fields.push(`${col} = $${params.length}${cast}`);
    };

    if (studentName !== undefined) {
      if (typeof studentName !== 'string' || !studentName.trim() || studentName.length > 150) return res.status(400).json({ error: 'Nome inválido.' });
      push('student_name', studentName.trim());
    }
    if (startTime !== undefined) {
      if (typeof startTime !== 'string' || !VALID_TIME_RE.test(startTime)) return res.status(400).json({ error: 'Horário inválido.' });
      push('start_time', startTime);
    }
    if (durationMinutes !== undefined) {
      const dur = Number(durationMinutes);
      if (!Number.isInteger(dur) || dur < 15 || dur > 480) return res.status(400).json({ error: 'Duração inválida.' });
      push('duration_minutes', dur);
    }
    if (priceCents !== undefined) {
      const price = Number(priceCents);
      if (!Number.isSafeInteger(price) || price < 0 || price > 100000000) return res.status(400).json({ error: 'Valor inválido.' });
      push('price_cents', price);
    }
    if (color !== undefined && VALID_COLORS.has(color)) push('color', color);
    if (note !== undefined) push('note', typeof note === 'string' ? note.trim().slice(0, 500) : '');
    if (weekday !== undefined) {
      const wd = Number(weekday);
      if (!Number.isInteger(wd) || wd < 0 || wd > 6) return res.status(400).json({ error: 'Dia da semana inválido.' });
      push('weekday', wd);
    }
    if (!fields.length) return res.status(400).json({ error: 'Nenhuma alteração informada.' });

    try {
      const r = await pool.query(
        `UPDATE lb_agenda.slots SET ${fields.join(', ')} WHERE id = $1 AND organization_id = $2 RETURNING *`,
        params
      );
      if (!r.rows.length) return res.status(404).json({ error: 'Horário não encontrado.' });
      await pool.query(
        `DELETE FROM lb_agenda.sessions
         WHERE organization_id = $1 AND slot_id = $2 AND status = 'scheduled' AND closing_id IS NULL`,
        [scope.organizationId, req.params.id]
      );
      res.json({ slot: normalizeSlotRow(r.rows[0]) });
    } catch (err: any) {
      console.error('[Agenda] patch slot:', err?.message || err);
      res.status(503).json({ error: 'Não foi possível atualizar o horário.' });
    }
  });

  // PUT /api/agenda/student-schedule — edit all recurring days & times of a student at once
  router.put('/student-schedule', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope || scope.supervision) return res.status(403).json({ error: 'Sem permissão para alterar a agenda.' });

    const {
      athleteId,
      studentName,
      originalStudentName,
      items,
      durationMinutes = 60,
      priceCents = 0,
      color = 'emerald',
      note = '',
      effectiveFrom,
      activeFrom,
      endsOn,
    } = req.body || {};

    const cleanName = typeof studentName === 'string' ? studentName.trim() : '';
    const matchName = typeof originalStudentName === 'string' && originalStudentName.trim() ? originalStudentName.trim() : cleanName;
    if (!cleanName || cleanName.length > 150) return res.status(400).json({ error: 'Informe o nome do aluno.' });

    if (!Array.isArray(items) || items.length === 0 || items.length > 7) {
      return res.status(400).json({ error: 'Selecione ao menos um dia da semana.' });
    }

    const parsedItems: Array<{ slotId: string | null; weekday: number; startTime: string }> = [];
    const seenWeekdays = new Set<number>();
    for (const raw of items) {
      const wd = Number(raw?.weekday);
      const st = typeof raw?.startTime === 'string' ? raw.startTime.trim() : '';
      const sid = typeof raw?.slotId === 'string' && VALID_UUID_RE.test(raw.slotId) ? raw.slotId : null;
      if (!Number.isInteger(wd) || wd < 0 || wd > 6) {
        return res.status(400).json({ error: 'Dia da semana inválido.' });
      }
      if (seenWeekdays.has(wd)) {
        return res.status(400).json({ error: 'Não repita o mesmo dia da semana na edição.' });
      }
      if (!VALID_TIME_RE.test(st)) {
        return res.status(400).json({ error: 'Informe todos os horários no formato HH:MM.' });
      }
      seenWeekdays.add(wd);
      parsedItems.push({ slotId: sid, weekday: wd, startTime: st });
    }

    const dur = Number(durationMinutes);
    if (!Number.isInteger(dur) || dur < 15 || dur > 480) {
      return res.status(400).json({ error: 'Duração deve estar entre 15 e 480 minutos.' });
    }
    const price = Number(priceCents);
    if (!Number.isSafeInteger(price) || price < 0 || price > 100000000) {
      return res.status(400).json({ error: 'Valor por aula inválido.' });
    }
    if (activeFrom !== undefined && activeFrom !== null && activeFrom !== '' && !isValidIsoDate(activeFrom)) {
      return res.status(400).json({ error: 'Data de início inválida.' });
    }
    if (endsOn !== undefined && endsOn !== null && endsOn !== '' && !isValidIsoDate(endsOn)) {
      return res.status(400).json({ error: 'Data de término inválida.' });
    }

    const cleanColor = typeof color === 'string' && VALID_COLORS.has(color) ? color : 'emerald';
    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 500) : '';
    const explicitStart = isValidIsoDate(activeFrom) ? activeFrom : null;
    const applyFrom = explicitStart || (isValidIsoDate(effectiveFrom) ? effectiveFrom : todaySaoPaulo());
    const hasExplicitEndsOn = endsOn !== undefined;
    const cleanEndsOn = isValidIsoDate(endsOn) ? endsOn : null;
    if (cleanEndsOn && cleanEndsOn < applyFrom) {
      return res.status(400).json({ error: 'A data de término deve ser igual ou posterior à data de início.' });
    }
    const archivedOnUpdate = hasExplicitEndsOn ? (cleanEndsOn ? addDaysIso(cleanEndsOn, 1) : null) : undefined;
    const today = todaySaoPaulo();
    const passedSlotIds = parsedItems.map((i) => i.slotId).filter((id): id is string => Boolean(id));
    const cleanAthleteId = typeof athleteId === 'string' && athleteId.trim() ? athleteId.trim() : null;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      if (cleanAthleteId) {
        const own = await client.query(
          `SELECT 1 FROM lb_accounts.athlete_scopes WHERE organization_id = $1 AND athlete_id = $2`,
          [scope.organizationId, cleanAthleteId]
        );
        if (!own.rows.length) {
          await client.query('ROLLBACK');
          return res.status(403).json({ error: 'Aluno não pertence à sua organização.' });
        }
      }

      const existingRes = cleanAthleteId
        ? await client.query(
            `SELECT * FROM lb_agenda.slots
             WHERE organization_id = $1 AND athlete_id = $2
               AND (archived_on IS NULL OR archived_on > $3::date OR id = ANY($4::uuid[]))
             ORDER BY weekday ASC, start_time ASC
             FOR UPDATE`,
            [scope.organizationId, cleanAthleteId, today, passedSlotIds]
          )
        : await client.query(
            `SELECT * FROM lb_agenda.slots
             WHERE organization_id = $1 AND athlete_id IS NULL AND lower(student_name) = lower($2)
               AND (archived_on IS NULL OR archived_on > $3::date OR id = ANY($4::uuid[]))
             ORDER BY weekday ASC, start_time ASC
             FOR UPDATE`,
            [scope.organizationId, matchName, today, passedSlotIds]
          );

      const existingRows = existingRes.rows;
      const usedExistingIds = new Set<string>();
      const matchedPairs: Array<{ existing: any; item: { slotId: string | null; weekday: number; startTime: string } }> = [];
      const toCreate: Array<{ weekday: number; startTime: string }> = [];

      // Pass 1: exact slotId or exact weekday match
      for (const item of parsedItems) {
        let match = item.slotId
          ? existingRows.find((r: any) => r.id === item.slotId && !usedExistingIds.has(r.id))
          : undefined;
        if (!match) {
          match = existingRows.find((r: any) => Number(r.weekday) === item.weekday && !usedExistingIds.has(r.id));
        }
        if (match) {
          usedExistingIds.add(match.id);
          matchedPairs.push({ existing: match, item });
        } else {
          toCreate.push({ weekday: item.weekday, startTime: item.startTime });
        }
      }

      // Check for overlaps with any other slots of the same student outside the matched set (e.g. separate bounded periods)
      const allStudentSlotsRes = await client.query(
        `SELECT * FROM lb_agenda.slots
         WHERE organization_id = $1`,
        [scope.organizationId]
      );
      const managedIds = new Set(existingRows.map((r: any) => r.id));
      const externalSlots = allStudentSlotsRes.rows.filter((r: any) => !managedIds.has(r.id)).map(normalizeSlotRow);
      for (const item of parsedItems) {
        const matchedEntry = matchedPairs.find((p) => p.item === item)?.existing;
        const itemStart = explicitStart || (matchedEntry
          ? (typeof matchedEntry.active_from === 'string'
              ? (matchedEntry.active_from.slice(0, 10) < applyFrom ? matchedEntry.active_from.slice(0, 10) : applyFrom)
              : applyFrom)
          : applyFrom);
        const itemArchivedOn = archivedOnUpdate !== undefined ? archivedOnUpdate : (matchedEntry?.archived_on ? String(matchedEntry.archived_on).slice(0, 10) : null);
        const conflict = externalSlots.find((ex) => {
          if (ex.weekday !== item.weekday) return false;
          if (!sameStudentIdentity(ex.athleteId, ex.studentName, cleanAthleteId, cleanName)) return false;
          if (!rangesOverlap(ex.activeFrom, ex.archivedOn, itemStart, itemArchivedOn)) return false;
          return timesOverlap(ex.startTime, ex.durationMinutes, item.startTime, dur);
        });
        if (conflict) {
          await client.query('ROLLBACK');
          const periodDesc = conflict.endsOn
            ? `${formatBrIso(conflict.activeFrom)} até ${formatBrIso(conflict.endsOn)}`
            : `a partir de ${formatBrIso(conflict.activeFrom)} sem término`;
          return res.status(409).json({
            error: `Conflito de horário para ${cleanName} na ${WEEKDAY_NAMES_PT[item.weekday]} às ${conflict.startTime} com o período existente (${periodDesc}).`,
          });
        }
      }

      const unmatchedExisting = existingRows.filter((r: any) => !usedExistingIds.has(r.id));
      const resultingSlots: any[] = [];
      let deletedCount = 0;
      let archivedCount = 0;

      // Handle removed slots cleanly
      for (const oldRow of unmatchedExisting) {
        const hasHistoryRes = await client.query(
          `SELECT EXISTS(
             SELECT 1 FROM lb_agenda.sessions
             WHERE organization_id = $1 AND slot_id = $2
               AND (status IN ('completed', 'missed') OR closing_id IS NOT NULL)
           ) AS has_history`,
          [scope.organizationId, oldRow.id]
        );
        const hasHistory = Boolean(hasHistoryRes.rows[0]?.has_history);

        if (!hasHistory) {
          await client.query(
            `DELETE FROM lb_agenda.sessions WHERE organization_id = $1 AND slot_id = $2 AND closing_id IS NULL`,
            [scope.organizationId, oldRow.id]
          );
          await client.query(
            `DELETE FROM lb_agenda.slots WHERE id = $1 AND organization_id = $2`,
            [oldRow.id, scope.organizationId]
          );
          deletedCount += 1;
        } else {
          await client.query(
            `DELETE FROM lb_agenda.sessions
             WHERE organization_id = $1 AND slot_id = $2
               AND session_date >= $3::date
               AND status IN ('scheduled', 'cancelled') AND closing_id IS NULL`,
            [scope.organizationId, oldRow.id, applyFrom]
          );
          await client.query(
            `UPDATE lb_agenda.slots
             SET archived_on = $3::date, paused_from = NULL, paused_until = NULL
             WHERE id = $1 AND organization_id = $2`,
            [oldRow.id, scope.organizationId, applyFrom]
          );
          archivedCount += 1;
        }
      }

      // Update matched existing slots in place
      for (const { existing, item } of matchedPairs) {
        const nextActiveFrom = explicitStart || (typeof existing.active_from === 'string'
          ? (existing.active_from.slice(0, 10) < applyFrom ? existing.active_from.slice(0, 10) : applyFrom)
          : applyFrom);
        const nextArchivedOn = archivedOnUpdate !== undefined ? archivedOnUpdate : existing.archived_on;

        const up = await client.query(
          `UPDATE lb_agenda.slots
           SET student_name = $3,
               weekday = $4,
               start_time = $5,
               duration_minutes = $6,
               price_cents = $7,
               color = $8,
               note = $9,
               active_from = $10::date,
               archived_on = $11::date
           WHERE id = $1 AND organization_id = $2
           RETURNING *`,
          [
            existing.id,
            scope.organizationId,
            cleanName,
            item.weekday,
            item.startTime,
            dur,
            price,
            cleanColor,
            cleanNote,
            nextActiveFrom,
            nextArchivedOn,
          ]
        );
        await client.query(
          `DELETE FROM lb_agenda.sessions
           WHERE organization_id = $1 AND slot_id = $2
             AND (
               session_date < $3::date
               OR session_date >= $4::date
               OR ($5::date IS NOT NULL AND session_date >= $5::date)
             )
             AND status = 'scheduled' AND closing_id IS NULL`,
          [scope.organizationId, existing.id, nextActiveFrom, applyFrom, nextArchivedOn]
        );
        resultingSlots.push(normalizeSlotRow(up.rows[0]));
      }

      // Create newly added weekdays
      const createArchivedOn = archivedOnUpdate !== undefined ? archivedOnUpdate : null;
      for (const item of toCreate) {
        const id = randomUUID();
        const ins = await client.query(
          `INSERT INTO lb_agenda.slots(id, organization_id, athlete_id, student_name, weekday, start_time, duration_minutes, price_cents, color, note, active_from, archived_on, created_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12::date,$13) RETURNING *`,
          [id, scope.organizationId, cleanAthleteId, cleanName, item.weekday, item.startTime, dur, price, cleanColor, cleanNote, applyFrom, createArchivedOn, scope.userId]
        );
        resultingSlots.push(normalizeSlotRow(ins.rows[0]));
      }

      resultingSlots.sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime));
      await client.query('COMMIT');
      res.json({ slots: resultingSlots, deletedCount, archivedCount });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[Agenda] student-schedule:', err?.message || err);
      res.status(503).json({ error: 'Não foi possível atualizar os dias e horários do aluno.' });
    } finally {
      client.release();
    }
  });

  // POST /api/agenda/slots/:id/archive
  router.post('/slots/:id/archive', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope || scope.supervision) return res.status(403).json({ error: 'Sem permissão para alterar a agenda.' });
    if (!VALID_UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Horário inválido.' });

    const archiveFrom = isValidIsoDate(req.body?.archivedOn) ? req.body.archivedOn : todaySaoPaulo();
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 160) : '';
    try {
      const r = await pool.query(
        `UPDATE lb_agenda.slots
         SET archived_on = $3::date, paused_from = NULL, paused_until = NULL, pause_reason = $4
         WHERE id = $1 AND organization_id = $2 RETURNING *`,
        [req.params.id, scope.organizationId, archiveFrom, reason]
      );
      if (!r.rows.length) return res.status(404).json({ error: 'Horário não encontrado.' });
      res.json({ archived: true, slot: normalizeSlotRow(r.rows[0]) });
    } catch (err: any) {
      console.error('[Agenda] archive slot:', err?.message || err);
      res.status(503).json({ error: 'Não foi possível encerrar a recorrência.' });
    }
  });

  // DELETE /api/agenda/slots/:id — delete an unrecorded/duplicate recurring slot (or archive safely if it has history)
  router.delete('/slots/:id', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope || scope.supervision) return res.status(403).json({ error: 'Sem permissão para alterar a agenda.' });
    if (!VALID_UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Horário inválido.' });

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const cur = await client.query(
        `SELECT * FROM lb_agenda.slots WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [req.params.id, scope.organizationId]
      );
      if (!cur.rows.length) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Horário não encontrado.' });
      }
      const hasHistoryRes = await client.query(
        `SELECT EXISTS(
           SELECT 1 FROM lb_agenda.sessions
           WHERE organization_id = $1 AND slot_id = $2
             AND (status IN ('completed', 'missed') OR closing_id IS NOT NULL)
         ) AS has_history`,
        [scope.organizationId, req.params.id]
      );
      const hasHistory = Boolean(hasHistoryRes.rows[0]?.has_history);

      if (!hasHistory) {
        await client.query(
          `DELETE FROM lb_agenda.sessions WHERE organization_id = $1 AND slot_id = $2 AND closing_id IS NULL`,
          [scope.organizationId, req.params.id]
        );
        await client.query(
          `DELETE FROM lb_agenda.slots WHERE id = $1 AND organization_id = $2`,
          [req.params.id, scope.organizationId]
        );
        await client.query('COMMIT');
        return res.json({ deleted: true, archived: false });
      }

      const today = todaySaoPaulo();
      await client.query(
        `DELETE FROM lb_agenda.sessions
         WHERE organization_id = $1 AND slot_id = $2
           AND session_date >= $3::date
           AND status IN ('scheduled', 'cancelled') AND closing_id IS NULL`,
        [scope.organizationId, req.params.id, today]
      );
      const upd = await client.query(
        `UPDATE lb_agenda.slots
         SET archived_on = $3::date, paused_from = NULL, paused_until = NULL, pause_reason = COALESCE(NULLIF(pause_reason, ''), 'Removido da grade ativa')
         WHERE id = $1 AND organization_id = $2
         RETURNING *`,
        [req.params.id, scope.organizationId, today]
      );
      await client.query('COMMIT');
      return res.json({ deleted: false, archived: true, slot: normalizeSlotRow(upd.rows[0]) });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[Agenda] delete slot:', err?.message || err);
      return res.status(503).json({ error: 'Não foi possível remover o horário fixo.' });
    } finally {
      client.release();
    }
  });

  // POST /api/agenda/unlink — pause (Férias/Viagem), indefinitely unlink, or reactivate student/slot(s)
  router.post('/unlink', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope || scope.supervision) return res.status(403).json({ error: 'Sem permissão para alterar a agenda.' });

    const {
      mode,
      scopeType = 'slot',
      slotId,
      athleteId,
      studentName,
      pausedFrom,
      pausedUntil,
      effectiveFrom,
      reason = '',
    } = req.body || {};

    if (mode !== 'temporary' && mode !== 'indefinite' && mode !== 'reactivate') {
      return res.status(400).json({ error: 'Modo de desvinculação inválido.' });
    }
    if (scopeType !== 'slot' && scopeType !== 'student') {
      return res.status(400).json({ error: 'Escopo inválido.' });
    }
    if (scopeType === 'slot' && (!slotId || !VALID_UUID_RE.test(slotId))) {
      return res.status(400).json({ error: 'Horário inválido.' });
    }
    const cleanAthleteId = typeof athleteId === 'string' && athleteId.trim() ? athleteId.trim() : null;
    const cleanName = typeof studentName === 'string' ? studentName.trim() : '';
    if (scopeType === 'student' && !cleanAthleteId && !cleanName) {
      return res.status(400).json({ error: 'Informe o aluno para desvincular.' });
    }

    const cleanReason = typeof reason === 'string' ? reason.trim().slice(0, 160) : '';
    const today = todaySaoPaulo();

    if (mode === 'temporary') {
      if (!isValidIsoDate(pausedFrom) || !isValidIsoDate(pausedUntil)) {
        return res.status(400).json({ error: 'Informe as datas de início e retorno da pausa.' });
      }
      if (pausedUntil < pausedFrom) {
        return res.status(400).json({ error: 'A data de retorno deve ser igual ou posterior à data de início.' });
      }
    }
    const archiveDate = isValidIsoDate(effectiveFrom) ? effectiveFrom : today;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      let targetRows: any[] = [];
      if (scopeType === 'slot') {
        const resSingle = await client.query(
          `SELECT id, athlete_id, student_name FROM lb_agenda.slots WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
          [slotId, scope.organizationId]
        );
        targetRows = resSingle.rows;
      } else {
        const resAll = await client.query(
          `SELECT id, athlete_id, student_name FROM lb_agenda.slots WHERE organization_id = $1 FOR UPDATE`,
          [scope.organizationId]
        );
        targetRows = resAll.rows.filter((r: any) =>
          sameStudentIdentity(r.athlete_id, r.student_name, cleanAthleteId, cleanName)
        );
      }

      const slotIds: string[] = targetRows.map((r: any) => r.id);
      if (!slotIds.length) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Nenhum horário fixo encontrado para atualizar.' });
      }

      let updatedRes: any;
      let removedScheduledCount = 0;
      if (mode === 'temporary') {
        updatedRes = await client.query(
          `UPDATE lb_agenda.slots
           SET paused_from = $3::date, paused_until = $4::date, pause_reason = $5
           WHERE organization_id = $1 AND id = ANY($2::uuid[])
           RETURNING *`,
          [scope.organizationId, slotIds, pausedFrom, pausedUntil, cleanReason || 'Pausa temporária']
        );
        const delSlotSessions = await client.query(
          `DELETE FROM lb_agenda.sessions
           WHERE organization_id = $1 AND slot_id = ANY($2::uuid[])
             AND session_date BETWEEN $3::date AND $4::date
             AND status = 'scheduled' AND closing_id IS NULL`,
          [scope.organizationId, slotIds, pausedFrom, pausedUntil]
        );
        removedScheduledCount += delSlotSessions.rowCount || 0;

        if (scopeType === 'student') {
          const orphanRes = await client.query(
            `SELECT id, athlete_id, student_name FROM lb_agenda.sessions
             WHERE organization_id = $1 AND slot_id IS NULL
               AND session_date BETWEEN $2::date AND $3::date
               AND status = 'scheduled' AND closing_id IS NULL
             FOR UPDATE`,
            [scope.organizationId, pausedFrom, pausedUntil]
          );
          const orphanIds = orphanRes.rows
            .filter((r: any) =>
              targetRows.some((t: any) => sameStudentIdentity(r.athlete_id, r.student_name, t.athlete_id, t.student_name)) ||
              sameStudentIdentity(r.athlete_id, r.student_name, cleanAthleteId, cleanName)
            )
            .map((r: any) => r.id);
          if (orphanIds.length) {
            const delOrphans = await client.query(
              `DELETE FROM lb_agenda.sessions WHERE organization_id = $1 AND id = ANY($2::uuid[])`,
              [scope.organizationId, orphanIds]
            );
            removedScheduledCount += delOrphans.rowCount || 0;
          }
        }
      } else if (mode === 'indefinite') {
        updatedRes = await client.query(
          `UPDATE lb_agenda.slots
           SET archived_on = $3::date, paused_from = NULL, paused_until = NULL, pause_reason = $4
           WHERE organization_id = $1 AND id = ANY($2::uuid[])
           RETURNING *`,
          [scope.organizationId, slotIds, archiveDate, cleanReason || 'Desvinculado por tempo indeterminado']
        );
        const delSlotSessions = await client.query(
          `DELETE FROM lb_agenda.sessions
           WHERE organization_id = $1 AND slot_id = ANY($2::uuid[])
             AND session_date >= $3::date
             AND status = 'scheduled' AND closing_id IS NULL`,
          [scope.organizationId, slotIds, archiveDate]
        );
        removedScheduledCount += delSlotSessions.rowCount || 0;

        if (scopeType === 'student') {
          const orphanRes = await client.query(
            `SELECT id, athlete_id, student_name FROM lb_agenda.sessions
             WHERE organization_id = $1 AND slot_id IS NULL
               AND session_date >= $2::date
               AND status = 'scheduled' AND closing_id IS NULL
             FOR UPDATE`,
            [scope.organizationId, archiveDate]
          );
          const orphanIds = orphanRes.rows
            .filter((r: any) =>
              targetRows.some((t: any) => sameStudentIdentity(r.athlete_id, r.student_name, t.athlete_id, t.student_name)) ||
              sameStudentIdentity(r.athlete_id, r.student_name, cleanAthleteId, cleanName)
            )
            .map((r: any) => r.id);
          if (orphanIds.length) {
            const delOrphans = await client.query(
              `DELETE FROM lb_agenda.sessions WHERE organization_id = $1 AND id = ANY($2::uuid[])`,
              [scope.organizationId, orphanIds]
            );
            removedScheduledCount += delOrphans.rowCount || 0;
          }
        }
      } else {
        updatedRes = await client.query(
          `UPDATE lb_agenda.slots
           SET archived_on = NULL, paused_from = NULL, paused_until = NULL, pause_reason = ''
           WHERE organization_id = $1 AND id = ANY($2::uuid[])
           RETURNING *`,
          [scope.organizationId, slotIds]
        );
      }

      await client.query('COMMIT');
      res.json({
        updatedCount: updatedRes.rows.length,
        removedScheduledCount,
        slots: updatedRes.rows.map(normalizeSlotRow),
      });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[Agenda] unlink error:', err?.message || err);
      res.status(503).json({ error: 'Não foi possível atualizar o vínculo do aluno.' });
    } finally {
      client.release();
    }
  });

  // POST /api/agenda/sessions — create one-off class
  router.post('/sessions', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope || scope.supervision) return res.status(403).json({ error: 'Sem permissão para alterar a agenda.' });

    const { athleteId, studentName, sessionDate, startTime, durationMinutes = 60, priceCents = 0, color = 'blue', status = 'scheduled', note = '' } = req.body || {};
    const cleanName = typeof studentName === 'string' ? studentName.trim() : '';
    if (!cleanName || cleanName.length > 150) return res.status(400).json({ error: 'Informe o nome do aluno.' });
    if (!isValidIsoDate(sessionDate)) return res.status(400).json({ error: 'Data da aula inválida.' });
    if (typeof startTime !== 'string' || !VALID_TIME_RE.test(startTime)) return res.status(400).json({ error: 'Horário inválido.' });
    const dur = Number(durationMinutes);
    if (!Number.isInteger(dur) || dur < 15 || dur > 480) return res.status(400).json({ error: 'Duração inválida.' });
    const price = Number(priceCents);
    if (!Number.isSafeInteger(price) || price < 0 || price > 100000000) return res.status(400).json({ error: 'Valor inválido.' });
    const cleanStatus = typeof status === 'string' && VALID_STATUSES.has(status) ? status : 'scheduled';
    const cleanColor = typeof color === 'string' && VALID_COLORS.has(color) ? color : 'blue';
    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 500) : '';
    const cleanAthleteId = typeof athleteId === 'string' && athleteId.trim() ? athleteId.trim() : null;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (cleanAthleteId) {
        const own = await client.query(
          `SELECT 1 FROM lb_accounts.athlete_scopes WHERE organization_id = $1 AND athlete_id = $2`,
          [scope.organizationId, cleanAthleteId]
        );
        if (!own.rows.length) {
          await client.query('ROLLBACK');
          return res.status(403).json({ error: 'Aluno não pertence à sua organização.' });
        }
      }

      // Prevent duplicate class for the same student on the same date & overlapping time
      const wd = weekdayFromIso(sessionDate);
      const [daySessionsRes, daySlotsRes] = await Promise.all([
        client.query(
          `SELECT * FROM lb_agenda.sessions
           WHERE organization_id = $1 AND session_date = $2::date`,
          [scope.organizationId, sessionDate]
        ),
        client.query(
          `SELECT * FROM lb_agenda.slots
           WHERE organization_id = $1 AND weekday = $2
             AND active_from <= $3::date
             AND (archived_on IS NULL OR archived_on > $3::date)`,
          [scope.organizationId, wd, sessionDate]
        ),
      ]);

      const daySessions = daySessionsRes.rows.map(normalizeSessionRow);
      const sessionConflict = daySessions.find(
        (s) =>
          s.status !== 'cancelled' &&
          sameStudentIdentity(s.athleteId, s.studentName, cleanAthleteId, cleanName) &&
          timesOverlap(s.startTime, s.durationMinutes, startTime, dur)
      );
      if (sessionConflict) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: `${cleanName} já possui uma aula em ${formatBrIso(sessionDate)} às ${sessionConflict.startTime}. Não é possível duplicar aulas no mesmo horário.`,
        });
      }

      const daySlots = daySlotsRes.rows.map(normalizeSlotRow);
      const cancelledSlotIds = new Set(daySessions.filter((s) => s.slotId).map((s) => s.slotId!));
      const slotConflict = daySlots.find((sl) => {
        if (cancelledSlotIds.has(sl.id)) return false;
        if (sl.pausedFrom && sl.pausedUntil && sessionDate >= sl.pausedFrom && sessionDate <= sl.pausedUntil) return false;
        if (!sameStudentIdentity(sl.athleteId, sl.studentName, cleanAthleteId, cleanName)) return false;
        return timesOverlap(sl.startTime, sl.durationMinutes, startTime, dur);
      });
      if (slotConflict) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: `${cleanName} já possui aula fixa em ${formatBrIso(sessionDate)} às ${slotConflict.startTime}. Não é possível duplicar aulas no mesmo horário.`,
        });
      }

      const id = randomUUID();
      const r = await client.query(
        `INSERT INTO lb_agenda.sessions(id, organization_id, slot_id, athlete_id, student_name, session_date, start_time, duration_minutes, price_cents, color, status, note, updated_by)
         VALUES($1,$2,NULL,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
        [id, scope.organizationId, cleanAthleteId, cleanName, sessionDate, startTime, dur, price, cleanColor, cleanStatus, cleanNote, scope.userId]
      );
      await client.query('COMMIT');
      res.status(201).json({ session: normalizeSessionRow(r.rows[0]) });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[Agenda] create session:', err?.message || err);
      res.status(503).json({ error: 'Não foi possível criar a aula.' });
    } finally {
      client.release();
    }
  });

  // POST /api/agenda/mark — 1-click OK / Não dada / Pendente / Cancelar / Remarcar data e hora
  router.post('/mark', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope || scope.supervision) return res.status(403).json({ error: 'Sem permissão para alterar a agenda.' });

    const { sessionId, slotId, sessionDate, newSessionDate, status, startTime, durationMinutes, priceCents, note, absenceActor, absenceReason } = req.body || {};
    if (typeof status !== 'string' || !VALID_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Status da aula inválido.' });
    }
    if (!isValidIsoDate(sessionDate)) {
      return res.status(400).json({ error: 'Data da aula inválida.' });
    }
    if (newSessionDate !== undefined && newSessionDate !== null && newSessionDate !== '' && !isValidIsoDate(newSessionDate)) {
      return res.status(400).json({ error: 'Nova data da aula inválida.' });
    }
    if (startTime !== undefined && startTime !== null && (typeof startTime !== 'string' || !VALID_TIME_RE.test(startTime))) {
      return res.status(400).json({ error: 'Informe o horário no formato HH:MM.' });
    }
    if (durationMinutes !== undefined && durationMinutes !== null) {
      const parsedDur = Number(durationMinutes);
      if (!Number.isInteger(parsedDur) || parsedDur < 15 || parsedDur > 480) {
        return res.status(400).json({ error: 'Duração deve estar entre 15 e 480 minutos.' });
      }
    }
    if (priceCents !== undefined && priceCents !== null) {
      const parsedPrice = Number(priceCents);
      if (!Number.isSafeInteger(parsedPrice) || parsedPrice < 0 || parsedPrice > 100000000) {
        return res.status(400).json({ error: 'Valor por aula inválido.' });
      }
    }

    const targetDate = isValidIsoDate(newSessionDate) ? newSessionDate : sessionDate;

    const resolveAbsenceActor = (fallback: string): '' | 'student' | 'coach' => {
      if (status !== 'missed') return '';
      if (absenceActor === 'student' || absenceActor === 'coach') return absenceActor;
      if (absenceActor === '') return '';
      return fallback === 'student' || fallback === 'coach' ? fallback : '';
    };
    const resolveAbsenceReason = (fallback: string): string => {
      if (status !== 'missed') return '';
      if (typeof absenceReason === 'string') return absenceReason.trim().slice(0, 300);
      return typeof fallback === 'string' ? fallback : '';
    };

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const checkMoveOrTimeConflict = async (opts: {
        athleteId: string | null;
        studentName: string;
        dateIso: string;
        start: string;
        dur: number;
        excludeSessionId?: string | null;
        excludeSlotIdOnOriginDate?: string | null;
      }): Promise<string | null> => {
        const wd = weekdayFromIso(opts.dateIso);
        const [sRes, slRes] = await Promise.all([
          client.query(
            `SELECT * FROM lb_agenda.sessions WHERE organization_id = $1 AND session_date = $2::date`,
            [scope.organizationId, opts.dateIso]
          ),
          client.query(
            `SELECT * FROM lb_agenda.slots
             WHERE organization_id = $1 AND weekday = $2
               AND active_from <= $3::date AND (archived_on IS NULL OR archived_on > $3::date)`,
            [scope.organizationId, wd, opts.dateIso]
          ),
        ]);
        const dSessions = sRes.rows.map(normalizeSessionRow);
        const conflictS = dSessions.find(
          (s) =>
            s.id !== opts.excludeSessionId &&
            s.status !== 'cancelled' &&
            sameStudentIdentity(s.athleteId, s.studentName, opts.athleteId, opts.studentName) &&
            timesOverlap(s.startTime, s.durationMinutes, opts.start, opts.dur)
        );
        if (conflictS) return conflictS.startTime;

        const handledSlots = new Set(dSessions.filter((s) => s.slotId).map((s) => s.slotId!));
        const dSlots = slRes.rows.map(normalizeSlotRow);
        const conflictSl = dSlots.find((sl) => {
          if (opts.excludeSlotIdOnOriginDate && sl.id === opts.excludeSlotIdOnOriginDate && opts.dateIso === sessionDate) {
            return false;
          }
          if (handledSlots.has(sl.id)) return false;
          if (sl.pausedFrom && sl.pausedUntil && opts.dateIso >= sl.pausedFrom && opts.dateIso <= sl.pausedUntil) return false;
          if (!sameStudentIdentity(sl.athleteId, sl.studentName, opts.athleteId, opts.studentName)) return false;
          return timesOverlap(sl.startTime, sl.durationMinutes, opts.start, opts.dur);
        });
        return conflictSl ? conflictSl.startTime : null;
      };

      if (slotId) {
        if (!VALID_UUID_RE.test(slotId)) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'Horário inválido.' });
        }
        const slotRes = await client.query(
          `SELECT * FROM lb_agenda.slots WHERE id = $1 AND organization_id = $2`,
          [slotId, scope.organizationId]
        );
        if (!slotRes.rows.length) {
          await client.query('ROLLBACK');
          return res.status(404).json({ error: 'Horário não encontrado.' });
        }
        const slot = slotRes.rows[0];
        const existing = await client.query(
          `SELECT * FROM lb_agenda.sessions WHERE slot_id = $1 AND session_date = $2::date FOR UPDATE`,
          [slotId, sessionDate]
        );
        if (existing.rows[0]?.closing_id) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'Esta aula já foi incluída em um fechamento mensal. Reabra o fechamento para alterar.' });
        }

        const effectiveStart = typeof startTime === 'string' && VALID_TIME_RE.test(startTime) ? startTime : (existing.rows[0]?.start_time || slot.start_time);
        const effectiveDur = durationMinutes !== undefined && durationMinutes !== null && Number.isInteger(Number(durationMinutes))
          ? Number(durationMinutes)
          : Number(existing.rows[0]?.duration_minutes || slot.duration_minutes);
        const effectivePrice = priceCents !== undefined && priceCents !== null && Number.isSafeInteger(Number(priceCents)) && Number(priceCents) >= 0
          ? Number(priceCents)
          : Number(existing.rows[0]?.price_cents ?? slot.price_cents);
        const effectiveNote = note !== undefined ? String(note).trim().slice(0, 500) : (existing.rows[0]?.note ?? slot.note ?? '');
        const effectiveActor = resolveAbsenceActor(existing.rows[0]?.absence_actor || '');
        const effectiveReason = resolveAbsenceReason(existing.rows[0]?.absence_reason || '');

        if (status !== 'cancelled' && (targetDate !== sessionDate || effectiveStart !== (existing.rows[0]?.start_time || slot.start_time))) {
          const conflictTime = await checkMoveOrTimeConflict({
            athleteId: slot.athlete_id || null,
            studentName: slot.student_name,
            dateIso: targetDate,
            start: effectiveStart,
            dur: effectiveDur,
            excludeSessionId: existing.rows[0]?.id || null,
            excludeSlotIdOnOriginDate: slotId,
          });
          if (conflictTime) {
            await client.query('ROLLBACK');
            return res.status(409).json({
              error: `${slot.student_name} já possui outra aula em ${formatBrIso(targetDate)} às ${conflictTime}.`,
            });
          }
        }

        if (targetDate !== sessionDate) {
          // Suppress the original recurring occurrence on sessionDate so materializeRange will not recreate it,
          // while leaving all other weeks of the recurring slot untouched.
          const originStart = existing.rows[0]?.start_time || slot.start_time;
          const originDur = Number(existing.rows[0]?.duration_minutes || slot.duration_minutes);
          const originPrice = Number(existing.rows[0]?.price_cents ?? slot.price_cents);
          await client.query(
            `INSERT INTO lb_agenda.sessions(id, organization_id, slot_id, athlete_id, student_name, session_date, start_time, duration_minutes, price_cents, color, status, note, absence_actor, absence_reason, updated_by, updated_at)
             VALUES($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10,'cancelled',$11,'','',$12,now())
             ON CONFLICT (slot_id, session_date) WHERE slot_id IS NOT NULL
             DO UPDATE SET status = 'cancelled', absence_actor = '', absence_reason = '',
               updated_by = EXCLUDED.updated_by, updated_at = now()`,
            [randomUUID(), scope.organizationId, slotId, slot.athlete_id, slot.student_name, sessionDate, originStart, originDur, originPrice, slot.color, existing.rows[0]?.note ?? slot.note ?? '', scope.userId]
          );

          const moved = await client.query(
            `INSERT INTO lb_agenda.sessions(id, organization_id, slot_id, athlete_id, student_name, session_date, start_time, duration_minutes, price_cents, color, status, note, absence_actor, absence_reason, updated_by, updated_at)
             VALUES($1,$2,NULL,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12,$13,$14,now())
             RETURNING *`,
            [randomUUID(), scope.organizationId, slot.athlete_id, slot.student_name, targetDate, effectiveStart, effectiveDur, effectivePrice, slot.color, status, effectiveNote, effectiveActor, effectiveReason, scope.userId]
          );
          await client.query('COMMIT');
          return res.json({ session: normalizeSessionRow(moved.rows[0]), movedFromDate: sessionDate });
        }

        const upserted = await client.query(
          `INSERT INTO lb_agenda.sessions(id, organization_id, slot_id, athlete_id, student_name, session_date, start_time, duration_minutes, price_cents, color, status, note, absence_actor, absence_reason, updated_by, updated_at)
           VALUES($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10,$11,$12,$13,$14,$15,now())
           ON CONFLICT (slot_id, session_date) WHERE slot_id IS NOT NULL
           DO UPDATE SET status = EXCLUDED.status, start_time = EXCLUDED.start_time, duration_minutes = EXCLUDED.duration_minutes,
             price_cents = EXCLUDED.price_cents, note = EXCLUDED.note, absence_actor = EXCLUDED.absence_actor, absence_reason = EXCLUDED.absence_reason,
             updated_by = EXCLUDED.updated_by, updated_at = now()
           RETURNING *`,
          [randomUUID(), scope.organizationId, slotId, slot.athlete_id, slot.student_name, sessionDate, effectiveStart, effectiveDur, effectivePrice, slot.color, status, effectiveNote, effectiveActor, effectiveReason, scope.userId]
        );
        await client.query('COMMIT');
        return res.json({ session: normalizeSessionRow(upserted.rows[0]) });
      }

      if (!sessionId || !VALID_UUID_RE.test(sessionId)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Informe a aula para atualizar.' });
      }
      const existing = await client.query(
        `SELECT * FROM lb_agenda.sessions WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [sessionId, scope.organizationId]
      );
      if (!existing.rows.length) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Aula não encontrada.' });
      }
      if (existing.rows[0].closing_id) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Esta aula já foi incluída em um fechamento mensal. Reabra o fechamento para alterar.' });
      }

      const row = existing.rows[0];
      const effectiveStart = typeof startTime === 'string' && VALID_TIME_RE.test(startTime) ? startTime : row.start_time;
      const effectiveDur = durationMinutes !== undefined && durationMinutes !== null && Number.isInteger(Number(durationMinutes)) ? Number(durationMinutes) : row.duration_minutes;
      const effectivePrice = priceCents !== undefined && priceCents !== null && Number.isSafeInteger(Number(priceCents)) && Number(priceCents) >= 0 ? Number(priceCents) : row.price_cents;
      const effectiveNote = note !== undefined ? String(note).trim().slice(0, 500) : row.note;
      const effectiveActor = resolveAbsenceActor(row.absence_actor || '');
      const effectiveReason = resolveAbsenceReason(row.absence_reason || '');

      const originDateStr = typeof row.session_date === 'string' ? row.session_date.slice(0, 10) : new Date(row.session_date).toISOString().slice(0, 10);
      if (status !== 'cancelled' && (targetDate !== originDateStr || effectiveStart !== row.start_time)) {
        const conflictTime = await checkMoveOrTimeConflict({
          athleteId: row.athlete_id || null,
          studentName: row.student_name,
          dateIso: targetDate,
          start: effectiveStart,
          dur: effectiveDur,
          excludeSessionId: sessionId,
        });
        if (conflictTime) {
          await client.query('ROLLBACK');
          return res.status(409).json({
            error: `${row.student_name} já possui outra aula em ${formatBrIso(targetDate)} às ${conflictTime}.`,
          });
        }
      }

      const updated = await client.query(
        `UPDATE lb_agenda.sessions
         SET status = $3, start_time = $4, duration_minutes = $5, price_cents = $6, note = $7, session_date = $8::date,
             absence_actor = $9, absence_reason = $10, updated_by = $11, updated_at = now()
         WHERE id = $1 AND organization_id = $2 RETURNING *`,
        [sessionId, scope.organizationId, status, effectiveStart, effectiveDur, effectivePrice, effectiveNote, targetDate, effectiveActor, effectiveReason, scope.userId]
      );
      await client.query('COMMIT');
      res.json({ session: normalizeSessionRow(updated.rows[0]) });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[Agenda] mark error:', err?.message || err);
      res.status(503).json({ error: 'Não foi possível atualizar o status da aula.' });
    } finally {
      client.release();
    }
  });

  // DELETE /api/agenda/sessions/:id — delete a one-off session (or mark slot occurrence cancelled)
  router.delete('/sessions/:id', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope || scope.supervision) return res.status(403).json({ error: 'Sem permissão para alterar a agenda.' });
    if (!VALID_UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Aula inválida.' });

    try {
      const cur = await pool.query(
        `SELECT * FROM lb_agenda.sessions WHERE id = $1 AND organization_id = $2`,
        [req.params.id, scope.organizationId]
      );
      if (!cur.rows.length) return res.status(404).json({ error: 'Aula não encontrada.' });
      if (cur.rows[0].closing_id) {
        return res.status(400).json({ error: 'Esta aula pertence a um fechamento mensal. Reabra o fechamento antes de excluir.' });
      }
      if (cur.rows[0].slot_id) {
        await pool.query(
          `UPDATE lb_agenda.sessions SET status = 'cancelled', updated_by = $3, updated_at = now() WHERE id = $1 AND organization_id = $2`,
          [req.params.id, scope.organizationId, scope.userId]
        );
      } else {
        await pool.query(`DELETE FROM lb_agenda.sessions WHERE id = $1 AND organization_id = $2`, [req.params.id, scope.organizationId]);
      }
      res.json({ deleted: true });
    } catch (err: any) {
      console.error('[Agenda] delete session:', err?.message || err);
      res.status(503).json({ error: 'Não foi possível remover a aula.' });
    }
  });

  // GET /api/agenda/summary?month=YYYY-MM — monthly closing per student
  router.get('/summary', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope) return res.status(403).json({ error: 'Acesso exclusivo do treinador.' });

    const today = todaySaoPaulo();
    const month = isValidMonth(req.query.month) ? req.query.month : today.slice(0, 7);
    const { start, end } = monthBounds(month);

    try {
      const [slotsRes, sessionsRes, closingsRes, otherMonthsOpenRes] = await Promise.all([
        pool.query(
          `SELECT * FROM lb_agenda.slots
           WHERE organization_id = $1 AND active_from <= $3::date AND (archived_on IS NULL OR archived_on > $2::date)`,
          [scope.organizationId, start, end]
        ),
        pool.query(
          `SELECT * FROM lb_agenda.sessions
           WHERE organization_id = $1 AND session_date BETWEEN $2::date AND $3::date`,
          [scope.organizationId, start, end]
        ),
        pool.query(
          `SELECT * FROM lb_agenda.closings
           WHERE organization_id = $1 AND month = $2 AND voided_at IS NULL
           ORDER BY created_at DESC`,
          [scope.organizationId, month]
        ),
        pool.query(
          `SELECT id, athlete_id, student_name, session_date, start_time, duration_minutes, price_cents, note
           FROM lb_agenda.sessions
           WHERE organization_id = $1
             AND status = 'completed'
             AND closing_id IS NULL
             AND (session_date < $2::date OR session_date > $3::date)
           ORDER BY session_date ASC, start_time ASC`,
          [scope.organizationId, start, end]
        ),
      ]);

      const closingIds = closingsRes.rows.map((c: any) => c.id);
      const closedDatesMap = new Map<string, string[]>();
      const closedSessionsMap = new Map<
        string,
        Array<{
          id: string;
          sessionDate: string;
          startTime: string;
          durationMinutes: number;
          priceCents: number;
          note: string;
        }>
      >();
      if (closingIds.length > 0) {
        const closedSessionsRes = await pool.query(
          `SELECT id, closing_id, session_date, start_time, duration_minutes, price_cents, note
           FROM lb_agenda.sessions
           WHERE organization_id = $1 AND closing_id = ANY($2::uuid[])
           ORDER BY session_date ASC, start_time ASC`,
          [scope.organizationId, closingIds]
        );
        for (const r of closedSessionsRes.rows) {
          const cid = r.closing_id;
          const iso =
            typeof r.session_date === 'string'
              ? r.session_date.slice(0, 10)
              : new Date(r.session_date).toISOString().slice(0, 10);
          const arr = closedDatesMap.get(cid) || [];
          arr.push(iso);
          closedDatesMap.set(cid, arr);

          const sessArr = closedSessionsMap.get(cid) || [];
          sessArr.push({
            id: r.id,
            sessionDate: iso,
            startTime: r.start_time,
            durationMinutes: Number(r.duration_minutes || 60),
            priceCents: Number(r.price_cents || 0),
            note: r.note || '',
          });
          closedSessionsMap.set(cid, sessArr);
        }
      }

      const slots = slotsRes.rows.map(normalizeSlotRow);
      const sessions = sessionsRes.rows.map(normalizeSessionRow);
      const events = materializeRange(start, end, slots, sessions);

      const closingMap = new Map<string, any[]>();
      for (const c of closingsRes.rows) {
        const list = closingMap.get(c.student_key) || [];
        list.push({
          id: c.id,
          month: c.month,
          studentKey: c.student_key,
          athleteId: c.athlete_id || null,
          studentName: c.student_name,
          sessionsCount: Number(c.sessions_count || 0),
          amountCents: Number(c.amount_cents || 0),
          method: c.method,
          paidOn: typeof c.paid_on === 'string' ? c.paid_on.slice(0, 10) : new Date(c.paid_on).toISOString().slice(0, 10),
          note: c.note || '',
          sessionDates: closedDatesMap.get(c.id) || [],
          sessions: closedSessionsMap.get(c.id) || [],
        });
        closingMap.set(c.student_key, list);
      }

      type OpenSessionSummaryItem = {
        id: string;
        sessionDate: string;
        startTime: string;
        durationMinutes: number;
        priceCents: number;
        note: string;
      };

      const studentsMap = new Map<
        string,
        {
          studentKey: string;
          athleteId: string | null;
          studentName: string;
          completedCount: number;
          missedCount: number;
          pendingPastCount: number;
          scheduledFutureCount: number;
          completedCents: number;
          closedCents: number;
          openCents: number;
          openSessionIds: string[];
          openSessions: OpenSessionSummaryItem[];
          otherMonthsOpenSessions: OpenSessionSummaryItem[];
          otherMonthsOpenCents: number;
          missedItems: Array<{
            id: string | null;
            sessionDate: string;
            startTime: string;
            absenceActor: '' | 'student' | 'coach';
            absenceReason: string;
          }>;
          cancelledItems: Array<{
            id: string | null;
            sessionDate: string;
            startTime: string;
            absenceActor: '' | 'student' | 'coach';
            absenceReason: string;
            note: string;
          }>;
          closings: any[];
        }
      >();

      const ensureStudentRow = (sk: string, athleteId: string | null, studentName: string) => {
        let row = studentsMap.get(sk);
        if (!row) {
          const closingsForStudent = closingMap.get(sk) || [];
          const closedTotal = closingsForStudent.reduce((acc, c) => acc + c.amountCents, 0);
          row = {
            studentKey: sk,
            athleteId,
            studentName,
            completedCount: 0,
            missedCount: 0,
            pendingPastCount: 0,
            scheduledFutureCount: 0,
            completedCents: 0,
            closedCents: closedTotal,
            openCents: 0,
            openSessionIds: [],
            openSessions: [],
            otherMonthsOpenSessions: [],
            otherMonthsOpenCents: 0,
            missedItems: [],
            cancelledItems: [],
            closings: closingsForStudent,
          };
          studentsMap.set(sk, row);
        }
        return row;
      };

      for (const ev of events) {
        const sk = makeStudentKey(ev.athleteId, ev.studentName);
        const row = ensureStudentRow(sk, ev.athleteId, ev.studentName);

        if (ev.status === 'completed') {
          row.completedCount += 1;
          row.completedCents += ev.priceCents;
          if (!ev.closingId && ev.id) {
            row.openCents += ev.priceCents;
            row.openSessionIds.push(ev.id);
            row.openSessions.push({
              id: ev.id,
              sessionDate: ev.sessionDate,
              startTime: ev.startTime,
              durationMinutes: ev.durationMinutes,
              priceCents: ev.priceCents,
              note: ev.note || '',
            });
          }
        } else if (ev.status === 'missed') {
          row.missedCount += 1;
          row.missedItems.push({
            id: ev.id,
            sessionDate: ev.sessionDate,
            startTime: ev.startTime,
            absenceActor: ev.absenceActor || '',
            absenceReason: ev.absenceReason || '',
          });
        } else if (ev.status === 'cancelled') {
          row.cancelledItems.push({
            id: ev.id,
            sessionDate: ev.sessionDate,
            startTime: ev.startTime,
            absenceActor: ev.absenceActor || '',
            absenceReason: ev.absenceReason || '',
            note: ev.note || '',
          });
        } else if (ev.status === 'scheduled') {
          if (ev.sessionDate <= today) {
            row.pendingPastCount += 1;
          } else {
            row.scheduledFutureCount += 1;
          }
        }
      }

      // Attach unclosed completed sessions from previous/other months so the coach can include them when closing
      for (const r of otherMonthsOpenRes.rows) {
        const sk = makeStudentKey(r.athlete_id || null, r.student_name);
        const row = ensureStudentRow(sk, r.athlete_id || null, r.student_name);
        const priceCents = Number(r.price_cents || 0);
        row.otherMonthsOpenSessions.push({
          id: r.id,
          sessionDate:
            typeof r.session_date === 'string'
              ? r.session_date.slice(0, 10)
              : new Date(r.session_date).toISOString().slice(0, 10),
          startTime: r.start_time,
          durationMinutes: Number(r.duration_minutes || 60),
          priceCents,
          note: r.note || '',
        });
        row.otherMonthsOpenCents += priceCents;
      }

      // Include any student who has a closing record even if slots were later edited
      for (const [sk, list] of closingMap.entries()) {
        if (!studentsMap.has(sk) && list.length > 0) {
          const closedTotal = list.reduce((acc, c) => acc + c.amountCents, 0);
          studentsMap.set(sk, {
            studentKey: sk,
            athleteId: list[0].athleteId || null,
            studentName: list[0].studentName,
            completedCount: 0,
            missedCount: 0,
            pendingPastCount: 0,
            scheduledFutureCount: 0,
            completedCents: closedTotal,
            closedCents: closedTotal,
            openCents: 0,
            openSessionIds: [],
            openSessions: [],
            otherMonthsOpenSessions: [],
            otherMonthsOpenCents: 0,
            missedItems: [],
            cancelledItems: [],
            closings: list,
          });
        }
      }

      const students = Array.from(studentsMap.values()).sort((a, b) => {
        if (b.openCents !== a.openCents) return b.openCents - a.openCents;
        const aTotalOpen = a.openCents + a.otherMonthsOpenCents;
        const bTotalOpen = b.openCents + b.otherMonthsOpenCents;
        if (bTotalOpen !== aTotalOpen) return bTotalOpen - aTotalOpen;
        return a.studentName.localeCompare(b.studentName, 'pt-BR');
      });

      const totals = students.reduce(
        (acc, s) => ({
          totalCompletedClasses: acc.totalCompletedClasses + s.completedCount,
          totalMissedClasses: acc.totalMissedClasses + s.missedCount,
          totalPendingMark: acc.totalPendingMark + s.pendingPastCount,
          totalEarnedCents: acc.totalEarnedCents + s.completedCents,
          totalClosedCents: acc.totalClosedCents + s.closedCents,
          totalOpenCents: acc.totalOpenCents + s.openCents,
        }),
        {
          totalCompletedClasses: 0,
          totalMissedClasses: 0,
          totalPendingMark: 0,
          totalEarnedCents: 0,
          totalClosedCents: 0,
          totalOpenCents: 0,
        }
      );

      res.json({ month, today, totals, students });
    } catch (err: any) {
      console.error('[Agenda] summary error:', err?.message || err);
      res.status(503).json({ error: 'Não foi possível calcular o fechamento do mês.' });
    }
  });

  // POST /api/agenda/close-month — close selected open completed sessions (same month or other months) and record receipt
  router.post('/close-month', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope || scope.supervision) return res.status(403).json({ error: 'Sem permissão para fechar o mês.' });

    const { month, studentKey, studentName, athleteId, sessionIds, amountCents, method = 'pix', paidOn, note = '' } = req.body || {};
    if (!isValidMonth(month)) return res.status(400).json({ error: 'Mês inválido.' });
    if (typeof studentKey !== 'string' || !studentKey.trim()) return res.status(400).json({ error: 'Aluno inválido.' });
    if (!Array.isArray(sessionIds) || sessionIds.length === 0 || sessionIds.some((id: any) => !VALID_UUID_RE.test(id))) {
      return res.status(400).json({ error: 'Nenhuma aula realizada selecionada para fechamento.' });
    }
    const uniqueSessionIds = [...new Set<string>(sessionIds)];
    const cleanMethod = typeof method === 'string' && VALID_METHODS.has(method) ? method : 'pix';
    const cleanPaidOn = isValidIsoDate(paidOn) ? paidOn : todaySaoPaulo();

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const sessionsRes = await client.query(
        `SELECT * FROM lb_agenda.sessions
         WHERE organization_id = $1
           AND id = ANY($2::uuid[])
           AND status = 'completed'
           AND closing_id IS NULL
         FOR UPDATE`,
        [scope.organizationId, uniqueSessionIds]
      );
      if (sessionsRes.rows.length !== uniqueSessionIds.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Algumas aulas selecionadas já foram fechadas ou não estão marcadas como OK.' });
      }
      const cleanAthleteId = typeof athleteId === 'string' && athleteId.trim() ? athleteId.trim() : null;
      const wrongStudent = sessionsRes.rows.some((r: any) => {
        if (cleanAthleteId && r.athlete_id) {
          return r.athlete_id !== cleanAthleteId;
        }
        return makeStudentKey(r.athlete_id, r.student_name) !== studentKey;
      });
      if (wrongStudent) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Todas as aulas do fechamento devem pertencer ao mesmo aluno.' });
      }

      const computedCents = sessionsRes.rows.reduce((acc: number, r: any) => acc + Number(r.price_cents || 0), 0);
      const finalCents = amountCents !== undefined && Number.isSafeInteger(Number(amountCents)) && Number(amountCents) >= 0 ? Number(amountCents) : computedCents;
      const closingId = randomUUID();
      const resolvedName = (typeof studentName === 'string' && studentName.trim()) || sessionsRes.rows[0].student_name;
      const resolvedAthleteId = cleanAthleteId || sessionsRes.rows[0].athlete_id || null;

      await client.query(
        `INSERT INTO lb_agenda.closings(id, organization_id, month, student_key, athlete_id, student_name, sessions_count, amount_cents, method, paid_on, note, created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::date,$11,$12)`,
        [closingId, scope.organizationId, month, studentKey, resolvedAthleteId, resolvedName, sessionsRes.rows.length, finalCents, cleanMethod, cleanPaidOn, typeof note === 'string' ? note.trim().slice(0, 500) : '', scope.userId]
      );
      await client.query(
        `UPDATE lb_agenda.sessions SET closing_id = $2, updated_at = now() WHERE organization_id = $1 AND id = ANY($3::uuid[])`,
        [scope.organizationId, closingId, uniqueSessionIds]
      );
      await client.query('COMMIT');
      res.status(201).json({ closingId, sessionsCount: sessionsRes.rows.length, amountCents: finalCents });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[Agenda] close-month:', err?.message || err);
      res.status(503).json({ error: 'Não foi possível registrar o fechamento.' });
    } finally {
      client.release();
    }
  });

  // POST /api/agenda/closings/:id/add-sessions — append open completed sessions to an existing closing
  router.post('/closings/:id/add-sessions', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope || scope.supervision) return res.status(403).json({ error: 'Sem permissão para alterar o fechamento.' });
    if (!VALID_UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Fechamento inválido.' });

    const { sessionIds, amountCents, note } = req.body || {};
    if (!Array.isArray(sessionIds) || sessionIds.length === 0 || sessionIds.some((id: any) => !VALID_UUID_RE.test(id))) {
      return res.status(400).json({ error: 'Selecione ao menos uma aula realizada para incluir.' });
    }
    const uniqueSessionIds = [...new Set<string>(sessionIds)];

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const closingRes = await client.query(
        `SELECT * FROM lb_agenda.closings
         WHERE id = $1 AND organization_id = $2 AND voided_at IS NULL
         FOR UPDATE`,
        [req.params.id, scope.organizationId]
      );
      if (!closingRes.rows.length) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Fechamento não encontrado ou já reaberto.' });
      }
      const closing = closingRes.rows[0];

      const sessionsRes = await client.query(
        `SELECT * FROM lb_agenda.sessions
         WHERE organization_id = $1
           AND id = ANY($2::uuid[])
           AND status = 'completed'
           AND closing_id IS NULL
         FOR UPDATE`,
        [scope.organizationId, uniqueSessionIds]
      );
      if (sessionsRes.rows.length !== uniqueSessionIds.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Algumas aulas selecionadas já foram fechadas ou não estão marcadas como OK.' });
      }
      const wrongStudent = sessionsRes.rows.some((r: any) => {
        if (closing.athlete_id && r.athlete_id) {
          return r.athlete_id !== closing.athlete_id;
        }
        return makeStudentKey(r.athlete_id, r.student_name) !== closing.student_key;
      });
      if (wrongStudent) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'As aulas selecionadas não pertencem a este aluno.' });
      }

      const addedCents = sessionsRes.rows.reduce((acc: number, r: any) => acc + Number(r.price_cents || 0), 0);
      const nextAmountCents =
        amountCents !== undefined && Number.isSafeInteger(Number(amountCents)) && Number(amountCents) >= 0
          ? Number(amountCents)
          : Number(closing.amount_cents || 0) + addedCents;
      const nextCount = Number(closing.sessions_count || 0) + sessionsRes.rows.length;
      const nextNote = typeof note === 'string' ? note.trim().slice(0, 500) : closing.note;

      await client.query(
        `UPDATE lb_agenda.sessions
         SET closing_id = $2, updated_at = now()
         WHERE organization_id = $1 AND id = ANY($3::uuid[])`,
        [scope.organizationId, closing.id, uniqueSessionIds]
      );
      await client.query(
        `UPDATE lb_agenda.closings
         SET sessions_count = $3, amount_cents = $4, note = $5
         WHERE id = $1 AND organization_id = $2`,
        [closing.id, scope.organizationId, nextCount, nextAmountCents, nextNote]
      );
      await client.query('COMMIT');
      res.json({
        closingId: closing.id,
        addedCount: sessionsRes.rows.length,
        sessionsCount: nextCount,
        amountCents: nextAmountCents,
      });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[Agenda] add-sessions to closing:', err?.message || err);
      res.status(503).json({ error: 'Não foi possível incluir as aulas no fechamento.' });
    } finally {
      client.release();
    }
  });

  // POST /api/agenda/closings/:id/void — reopen a closing if needed
  router.post('/closings/:id/void', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope || scope.supervision) return res.status(403).json({ error: 'Sem permissão para reabrir fechamento.' });
    if (!VALID_UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Fechamento inválido.' });

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const r = await client.query(
        `UPDATE lb_agenda.closings SET voided_at = now() WHERE id = $1 AND organization_id = $2 AND voided_at IS NULL RETURNING id`,
        [req.params.id, scope.organizationId]
      );
      if (!r.rows.length) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Fechamento não encontrado.' });
      }
      await client.query(
        `UPDATE lb_agenda.sessions SET closing_id = NULL, updated_at = now() WHERE organization_id = $1 AND closing_id = $2`,
        [scope.organizationId, req.params.id]
      );
      await client.query('COMMIT');
      res.json({ voided: true });
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[Agenda] void closing:', err?.message || err);
      res.status(503).json({ error: 'Não foi possível reabrir o fechamento.' });
    } finally {
      client.release();
    }
  });

  // GET /api/agenda/financial-feed — integrated financial summary & receipts for Billing ("Mensalidades e recebimentos")
  router.get('/financial-feed', async (req: any, res) => {
    const scope = resolveScope(req);
    if (!scope) return res.status(403).json({ error: 'Acesso exclusivo do treinador.' });

    const today = todaySaoPaulo();
    const currentMonth = today.slice(0, 7);
    const currentMonthStart = `${currentMonth}-01`;

    try {
      const [closingsRes, openSessionsRes, totalsRes] = await Promise.all([
        pool.query(
          `SELECT id, month, student_key, athlete_id, student_name, sessions_count, amount_cents, method,
                  paid_on::text AS paid_on, note, created_at
           FROM lb_agenda.closings
           WHERE organization_id = $1 AND voided_at IS NULL
           ORDER BY paid_on DESC, created_at DESC
           LIMIT 500`,
          [scope.organizationId]
        ),
        pool.query(
          `SELECT id, athlete_id, student_name, session_date::text AS session_date, start_time,
                  duration_minutes, price_cents, note
           FROM lb_agenda.sessions
           WHERE organization_id = $1
             AND status = 'completed'
             AND closing_id IS NULL
           ORDER BY session_date ASC, start_time ASC
           LIMIT 2000`,
          [scope.organizationId]
        ),
        pool.query(
          `SELECT
             COALESCE((
               SELECT sum(amount_cents)
               FROM lb_agenda.closings
               WHERE organization_id = $1
                 AND voided_at IS NULL
                 AND paid_on >= $2::date
                 AND paid_on < ($2::date + interval '1 month')::date
             ), 0)::bigint AS current_month_received_cents,
             COALESCE((
               SELECT sum(price_cents)
               FROM lb_agenda.sessions
               WHERE organization_id = $1
                 AND status = 'completed'
                 AND closing_id IS NULL
             ), 0)::bigint AS total_open_cents,
             COALESCE((
               SELECT count(*)
               FROM lb_agenda.sessions
               WHERE organization_id = $1
                 AND status = 'completed'
                 AND closing_id IS NULL
             ), 0)::integer AS total_open_count`,
          [scope.organizationId, currentMonthStart]
        ),
      ]);

      const closingIds = closingsRes.rows.map((r: any) => r.id);
      const sessionDatesByClosing = new Map<string, string[]>();
      if (closingIds.length > 0) {
        const closedSessionsRes = await pool.query(
          `SELECT closing_id, session_date::text AS session_date
           FROM lb_agenda.sessions
           WHERE organization_id = $1 AND closing_id = ANY($2::uuid[])
           ORDER BY session_date ASC, start_time ASC`,
          [scope.organizationId, closingIds]
        );
        for (const r of closedSessionsRes.rows) {
          const arr = sessionDatesByClosing.get(r.closing_id) || [];
          arr.push(String(r.session_date).slice(0, 10));
          sessionDatesByClosing.set(r.closing_id, arr);
        }
      }

      const closings = closingsRes.rows.map((c: any) => ({
        id: c.id,
        month: c.month,
        studentKey: c.student_key,
        athleteId: c.athlete_id || null,
        studentName: c.student_name,
        sessionsCount: Number(c.sessions_count || 0),
        amountCents: Number(c.amount_cents || 0),
        method: c.method || 'pix',
        paidOn: String(c.paid_on).slice(0, 10),
        note: c.note || '',
        sessionDates: sessionDatesByClosing.get(c.id) || [],
      }));

      const openSessions = openSessionsRes.rows.map((s: any) => ({
        id: s.id,
        studentKey: makeStudentKey(s.athlete_id || null, s.student_name),
        athleteId: s.athlete_id || null,
        studentName: s.student_name,
        sessionDate: String(s.session_date).slice(0, 10),
        startTime: s.start_time,
        durationMinutes: Number(s.duration_minutes || 60),
        priceCents: Number(s.price_cents || 0),
        note: s.note || '',
      }));

      const totalsRow = totalsRes.rows[0] || {};
      res.json({
        currentMonth,
        totals: {
          currentMonthReceivedCents: Number(totalsRow.current_month_received_cents || 0),
          totalOpenCents: Number(totalsRow.total_open_cents || 0),
          totalOpenCount: Number(totalsRow.total_open_count || 0),
        },
        closings,
        openSessions,
      });
    } catch (err: any) {
      console.error('[Agenda] financial-feed error:', err?.message || err);
      res.status(503).json({ error: 'Não foi possível carregar os fechamentos da agenda.' });
    }
  });

  return router;
}
