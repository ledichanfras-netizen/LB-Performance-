import type {
  Athlete,
  ExternalSession,
  MatchEvent,
  MatveevPhaseConfig,
  MatveevPhaseKey,
  MatveevPlan,
  Workout,
} from '../types';

export const MATVEEV_PHASE_META: Record<
  MatveevPhaseKey,
  { label: string; shortLabel: string; defaultFocus: string; hint: string }
> = {
  general: {
    label: 'Preparatório Geral',
    shortLabel: 'Prep. Geral',
    defaultFocus: 'Base aeróbia, resistência muscular e mobilidade',
    hint: 'Volume alto · intensidade baixa/moderada',
  },
  specific: {
    label: 'Preparatório Específico',
    shortLabel: 'Prep. Específico',
    defaultFocus: 'Ritmo de prova, limiares e economia',
    hint: 'Intensidade ganha peso sobre o volume',
  },
  competitive: {
    label: 'Competitivo / Peak',
    shortLabel: 'Competitivo',
    defaultFocus: 'Polimento, ajuste fino e forma máxima',
    hint: 'Redução de fadiga · busca do peak',
  },
  transition: {
    label: 'Transição',
    shortLabel: 'Transição',
    defaultFocus: 'Recuperação física e mental (descanso ativo)',
    hint: 'Redução drástica de carga',
  },
};

export const MATVEEV_PHASE_ORDER: MatveevPhaseKey[] = [
  'general',
  'specific',
  'competitive',
  'transition',
];

export type MatveevRangePreset = 'cycle' | '8w' | '12w' | 'all';

export interface MatveevWeekPoint {
  index: number;
  label: string;         // Ex.: S1
  startDate: string;     // YYYY-MM-DD (Monday)
  endDate: string;       // YYYY-MM-DD (Sunday)
  rangeShort: string;    // Ex.: 02/11
  phaseKey: MatveevPhaseKey | null;
  phaseLabel: string;
  totalMinutes: number;
  totalLoad: number;     // Internal load (duration * RPE)
  avgRpe: number | null; // Average PSE only over sessions with numeric PSE
  completedCount: number;
  externalCount: number;
  pendingCount: number;
  missedCount: number;
  missingDurationCount: number;
  missingPseCount: number;
  matches: Array<{
    id: string;
    title: string;
    date: string;
    priority: 'A' | 'B' | 'C';
    status: MatchEvent['status'];
  }>;
  hasPrimaryRace: boolean;
  isCurrentWeek: boolean;
}

export interface MatveevPhaseSummary {
  key: MatveevPhaseKey;
  label: string;
  shortLabel: string;
  startDate: string;
  endDate: string;
  focus: string;
  weekCount: number;
  totalMinutes: number;
  totalLoad: number;
  avgRpe: number | null;
  completedSessions: number;
  primaryRaceCount: number;
}

export interface MatveevModelResult {
  cycleStart: string;
  cycleEnd: string;
  isSuggested: boolean;
  phases: MatveevPhaseConfig[];
  weeks: MatveevWeekPoint[];
  phaseSummaries: MatveevPhaseSummary[];
  targetRace: {
    id: string;
    title: string;
    date: string;
    priority: 'A' | 'B' | 'C';
  } | null;
  kpis: {
    activeWeek: MatveevWeekPoint | null;
    previousWeek: MatveevWeekPoint | null;
    minutesDeltaPct: number | null;
    loadDeltaPct: number | null;
    avgWeeklyLoad: number | null;
    avgWeeklyMinutes: number | null;
    avgRpe: number | null;
    activePhaseLabel: string;
    activeWeekPosition: string;
    totalWeeks: number;
    hasAnyCompletedData: boolean;
    totalMissingDuration: number;
    totalMissingPse: number;
  };
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeIsoDate(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const m = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m && ISO_DATE_RE.test(m[1]) ? m[1] : '';
}

function parseUtcDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
}

function toIsoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysIso(iso: string, days: number): string {
  const d = parseUtcDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toIsoDate(d);
}

export function diffDaysIso(start: string, end: string): number {
  const ms = parseUtcDate(end).getTime() - parseUtcDate(start).getTime();
  return Math.round(ms / 86400000);
}

export function startOfWeekMondayIso(iso: string): string {
  const d = parseUtcDate(iso);
  const dow = d.getUTCDay(); // 0=Sun..6=Sat
  const offset = dow === 0 ? -6 : 1 - dow;
  d.setUTCDate(d.getUTCDate() + offset);
  return toIsoDate(d);
}

export function endOfWeekSundayIso(iso: string): string {
  return addDaysIso(startOfWeekMondayIso(iso), 6);
}

export function formatBrDate(iso?: string | null): string {
  const clean = normalizeIsoDate(iso);
  if (!clean) return '—';
  return `${clean.slice(8, 10)}/${clean.slice(5, 7)}/${clean.slice(0, 4)}`;
}

export function formatBrDayMonth(iso?: string | null): string {
  const clean = normalizeIsoDate(iso);
  if (!clean) return '—';
  return `${clean.slice(8, 10)}/${clean.slice(5, 7)}`;
}

export function isValidMatveevPlan(plan?: MatveevPlan | null): plan is MatveevPlan {
  if (!plan || !Array.isArray(plan.phases) || plan.phases.length === 0) return false;
  return plan.phases.some(
    (p) =>
      p &&
      MATVEEV_PHASE_ORDER.includes(p.key) &&
      Boolean(normalizeIsoDate(p.startDate)) &&
      Boolean(normalizeIsoDate(p.endDate)) &&
      normalizeIsoDate(p.startDate) <= normalizeIsoDate(p.endDate)
  );
}

function normalizePhases(raw: MatveevPhaseConfig[]): MatveevPhaseConfig[] {
  const byKey = new Map<MatveevPhaseKey, MatveevPhaseConfig>();
  for (const item of raw) {
    if (!item || !MATVEEV_PHASE_ORDER.includes(item.key)) continue;
    const startDate = normalizeIsoDate(item.startDate);
    const endDate = normalizeIsoDate(item.endDate);
    if (!startDate || !endDate || startDate > endDate) continue;
    const meta = MATVEEV_PHASE_META[item.key];
    byKey.set(item.key, {
      key: item.key,
      label: meta.label,
      startDate,
      endDate,
      focus: typeof item.focus === 'string' && item.focus.trim() ? item.focus.trim() : meta.defaultFocus,
    });
  }
  return MATVEEV_PHASE_ORDER.map((key) => byKey.get(key)).filter(Boolean) as MatveevPhaseConfig[];
}

function pickPrimaryRace(
  matches: ReadonlyArray<MatchEvent> = [],
  todayIso: string,
  periodStart?: string,
  periodEnd?: string
): MatveevModelResult['targetRace'] {
  const valid = matches
    .filter((m) => m && m.status !== 'Cancelado' && normalizeIsoDate(m.date))
    .map((m) => ({
      id: m.id,
      title: m.title || 'Prova alvo',
      date: normalizeIsoDate(m.date),
      priority: (m.priority === 'A' || m.priority === 'B' || m.priority === 'C' ? m.priority : 'C') as
        | 'A'
        | 'B'
        | 'C',
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (!valid.length) return null;

  // Prefer Priority A inside cycle or upcoming
  if (periodStart && periodEnd) {
    const inCycleA = valid.find((m) => m.priority === 'A' && m.date >= periodStart && m.date <= periodEnd);
    if (inCycleA) return inCycleA;
  }
  const upcomingA = valid.find((m) => m.priority === 'A' && m.date >= todayIso);
  if (upcomingA) return upcomingA;

  const anyA = valid[valid.length - 1]?.priority === 'A' ? valid.filter((m) => m.priority === 'A').slice(-1)[0] : valid.find((m) => m.priority === 'A');
  if (anyA) return anyA;

  const upcomingAny = valid.find((m) => m.date >= todayIso);
  return upcomingAny || valid[valid.length - 1];
}

export function suggestMatveevPhases(params: {
  todayIso: string;
  periodizationStart?: string;
  periodizationEnd?: string;
  workouts?: ReadonlyArray<Workout>;
  externalSessions?: ReadonlyArray<ExternalSession>;
  matches?: ReadonlyArray<MatchEvent>;
}): { phases: MatveevPhaseConfig[]; targetRace: MatveevModelResult['targetRace'] } {
  const { todayIso, periodizationStart, periodizationEnd, workouts = [], externalSessions = [], matches = [] } = params;

  const pStart = normalizeIsoDate(periodizationStart);
  const pEnd = normalizeIsoDate(periodizationEnd);
  const targetRace = pickPrimaryRace(matches, todayIso, pStart || undefined, pEnd || undefined);

  const sessionDates = [
    ...workouts.map((w) => normalizeIsoDate(w?.date)),
    ...externalSessions.map((s) => normalizeIsoDate(s?.date)),
  ]
    .filter(Boolean)
    .sort();

  const earliestData = sessionDates[0] || '';
  let start = pStart || earliestData || startOfWeekMondayIso(todayIso);
  // Keep suggested cycle practical (avoid spanning > 32 weeks automatically)
  if (!pStart && earliestData && diffDaysIso(earliestData, todayIso) > 140) {
    start = startOfWeekMondayIso(addDaysIso(todayIso, -56));
  }
  start = startOfWeekMondayIso(start);

  let preRaceEnd = '';
  if (targetRace && targetRace.date > addDaysIso(start, 14)) {
    preRaceEnd = targetRace.date;
  } else if (pEnd && pEnd > addDaysIso(start, 14)) {
    preRaceEnd = pEnd;
  } else {
    preRaceEnd = addDaysIso(start, 76); // ~11 weeks build + 1 week transition
  }

  // Ensure end covers at least 4 weeks for meaningful Matveev progression
  if (diffDaysIso(start, preRaceEnd) < 27) {
    preRaceEnd = addDaysIso(start, 27);
  }

  const totalBuildDays = diffDaysIso(start, preRaceEnd) + 1;
  const generalDays = Math.max(7, Math.round(totalBuildDays * 0.45));
  const specificDays = Math.max(7, Math.round(totalBuildDays * 0.35));
  const generalEnd = addDaysIso(start, generalDays - 1);
  const specificStart = addDaysIso(generalEnd, 1);
  const specificEnd = addDaysIso(specificStart, specificDays - 1);
  const competitiveStart = addDaysIso(specificEnd, 1);
  const competitiveEnd = preRaceEnd >= competitiveStart ? preRaceEnd : competitiveStart;
  const transitionStart = addDaysIso(competitiveEnd, 1);
  const transitionEnd = addDaysIso(transitionStart, 6);

  const phases: MatveevPhaseConfig[] = [
    {
      key: 'general',
      label: MATVEEV_PHASE_META.general.label,
      startDate: start,
      endDate: generalEnd,
      focus: MATVEEV_PHASE_META.general.defaultFocus,
    },
    {
      key: 'specific',
      label: MATVEEV_PHASE_META.specific.label,
      startDate: specificStart,
      endDate: specificEnd,
      focus: MATVEEV_PHASE_META.specific.defaultFocus,
    },
    {
      key: 'competitive',
      label: MATVEEV_PHASE_META.competitive.label,
      startDate: competitiveStart,
      endDate: competitiveEnd,
      focus: MATVEEV_PHASE_META.competitive.defaultFocus,
    },
    {
      key: 'transition',
      label: MATVEEV_PHASE_META.transition.label,
      startDate: transitionStart,
      endDate: transitionEnd,
      focus: MATVEEV_PHASE_META.transition.defaultFocus,
    },
  ];

  return { phases, targetRace };
}

function resolvePhaseForWeek(
  weekStart: string,
  weekEnd: string,
  phases: MatveevPhaseConfig[]
): MatveevPhaseConfig | null {
  if (!phases.length) return null;
  // Choose phase with maximum day overlap with this week
  let best: MatveevPhaseConfig | null = null;
  let bestOverlap = 0;
  for (const p of phases) {
    const overlapStart = p.startDate > weekStart ? p.startDate : weekStart;
    const overlapEnd = p.endDate < weekEnd ? p.endDate : weekEnd;
    if (overlapStart <= overlapEnd) {
      const days = diffDaysIso(overlapStart, overlapEnd) + 1;
      if (days > bestOverlap) {
        bestOverlap = days;
        best = p;
      }
    }
  }
  return best;
}

function deltaPct(curr: number, prev: number): number | null {
  if (prev <= 0) return null;
  return Math.round(((curr - prev) / prev) * 100);
}

export function buildMatveevModel(
  athlete: Pick<
    Athlete,
    'workouts' | 'externalSessions' | 'matches' | 'periodizationStart' | 'periodizationEnd' | 'matveevPlan'
  >,
  options: { todayIso: string; range?: MatveevRangePreset }
): MatveevModelResult {
  const { todayIso, range = 'cycle' } = options;
  const workouts = athlete.workouts || [];
  const externalSessions = athlete.externalSessions || [];
  const matches = (athlete.matches || []).filter((m) => m && m.status !== 'Cancelado' && normalizeIsoDate(m.date));

  const suggested = suggestMatveevPhases({
    todayIso,
    periodizationStart: athlete.periodizationStart,
    periodizationEnd: athlete.periodizationEnd,
    workouts,
    externalSessions,
    matches,
  });

  const savedValid = isValidMatveevPlan(athlete.matveevPlan);
  const phases = savedValid ? normalizePhases(athlete.matveevPlan!.phases) : suggested.phases;
  const isSuggested = !savedValid;

  const phaseStart = phases.reduce((min, p) => (p.startDate < min ? p.startDate : min), phases[0].startDate);
  const phaseEnd = phases.reduce((max, p) => (p.endDate > max ? p.endDate : max), phases[0].endDate);

  let viewStart = startOfWeekMondayIso(phaseStart);
  let viewEnd = endOfWeekSundayIso(phaseEnd);

  if (range === '8w') {
    viewEnd = endOfWeekSundayIso(todayIso > phaseEnd ? todayIso : phaseEnd);
    viewStart = startOfWeekMondayIso(addDaysIso(viewEnd, -55));
    if (viewStart < startOfWeekMondayIso(phaseStart) && diffDaysIso(phaseStart, phaseEnd) < 55) {
      viewStart = startOfWeekMondayIso(phaseStart);
    }
  } else if (range === '12w') {
    viewEnd = endOfWeekSundayIso(todayIso > phaseEnd ? todayIso : phaseEnd);
    viewStart = startOfWeekMondayIso(addDaysIso(viewEnd, -83));
  } else if (range === 'all') {
    const allDates = [
      phaseStart,
      phaseEnd,
      ...workouts.map((w) => normalizeIsoDate(w?.date)).filter(Boolean),
      ...externalSessions.map((s) => normalizeIsoDate(s?.date)).filter(Boolean),
      ...matches.map((m) => normalizeIsoDate(m?.date)).filter(Boolean),
    ].sort();
    viewStart = startOfWeekMondayIso(allDates[0] || phaseStart);
    viewEnd = endOfWeekSundayIso(allDates[allDates.length - 1] || phaseEnd);
    // Safety cap: keep latest 36 weeks to preserve readability
    if (diffDaysIso(viewStart, viewEnd) > 252) {
      viewStart = startOfWeekMondayIso(addDaysIso(viewEnd, -251));
    }
  }

  const weeks: MatveevWeekPoint[] = [];
  const currentWeekStart = startOfWeekMondayIso(todayIso);
  let cursor = viewStart;
  let idx = 1;
  while (cursor <= viewEnd && idx <= 40) {
    const wEnd = addDaysIso(cursor, 6);
    const phase = resolvePhaseForWeek(cursor, wEnd, phases);
    weeks.push({
      index: idx,
      label: `S${idx}`,
      startDate: cursor,
      endDate: wEnd,
      rangeShort: formatBrDayMonth(cursor),
      phaseKey: phase ? phase.key : null,
      phaseLabel: phase ? phase.label : 'Fora do ciclo',
      totalMinutes: 0,
      totalLoad: 0,
      avgRpe: null,
      completedCount: 0,
      externalCount: 0,
      pendingCount: 0,
      missedCount: 0,
      missingDurationCount: 0,
      missingPseCount: 0,
      matches: [],
      hasPrimaryRace: false,
      isCurrentWeek: cursor === currentWeekStart,
    });
    cursor = addDaysIso(cursor, 7);
    idx += 1;
  }

  const weekByStart = new Map<string, MatveevWeekPoint>();
  for (const w of weeks) weekByStart.set(w.startDate, w);

  const rpeAccumulator = new Map<string, { sum: number; count: number }>();
  const addRpe = (weekStart: string, rpe: number) => {
    const cur = rpeAccumulator.get(weekStart) || { sum: 0, count: 0 };
    cur.sum += rpe;
    cur.count += 1;
    rpeAccumulator.set(weekStart, cur);
  };

  for (const w of workouts) {
    const day = normalizeIsoDate(w?.date);
    if (!day) continue;
    const wkStart = startOfWeekMondayIso(day);
    const bucket = weekByStart.get(wkStart);
    if (!bucket) continue;

    if (w.status === 'completed') {
      bucket.completedCount += 1;
      const dur = typeof w.durationMinutes === 'number' && Number.isFinite(w.durationMinutes) && w.durationMinutes > 0
        ? w.durationMinutes
        : null;
      const rpe = typeof w.rpe === 'number' && Number.isFinite(w.rpe) && w.rpe >= 0 && w.rpe <= 10
        ? w.rpe
        : null;

      if (dur !== null) bucket.totalMinutes += dur;
      else bucket.missingDurationCount += 1;

      if (rpe !== null) addRpe(wkStart, rpe);
      else bucket.missingPseCount += 1;

      if (dur !== null && rpe !== null) {
        bucket.totalLoad += dur * rpe;
      }
    } else if (w.status === 'missed') {
      bucket.missedCount += 1;
    } else {
      bucket.pendingCount += 1;
    }
  }

  for (const s of externalSessions) {
    const day = normalizeIsoDate(s?.date);
    if (!day) continue;
    const wkStart = startOfWeekMondayIso(day);
    const bucket = weekByStart.get(wkStart);
    if (!bucket) continue;

    bucket.externalCount += 1;
    const dur = typeof s.durationMinutes === 'number' && Number.isFinite(s.durationMinutes) && s.durationMinutes > 0
      ? s.durationMinutes
      : null;
    const rpe = typeof s.rpe === 'number' && Number.isFinite(s.rpe) && s.rpe >= 0 && s.rpe <= 10
      ? s.rpe
      : null;

    if (dur !== null) bucket.totalMinutes += dur;
    else bucket.missingDurationCount += 1;

    if (rpe !== null) addRpe(wkStart, rpe);
    else bucket.missingPseCount += 1;

    if (dur !== null && rpe !== null) {
      bucket.totalLoad += dur * rpe;
    } else if (typeof s.load === 'number' && Number.isFinite(s.load) && s.load > 0) {
      bucket.totalLoad += s.load;
    }
  }

  for (const m of matches) {
    const day = normalizeIsoDate(m.date);
    if (!day) continue;
    const wkStart = startOfWeekMondayIso(day);
    const bucket = weekByStart.get(wkStart);
    if (!bucket) continue;
    const priority = (m.priority === 'A' || m.priority === 'B' || m.priority === 'C' ? m.priority : 'C') as 'A' | 'B' | 'C';
    bucket.matches.push({
      id: m.id,
      title: m.title || 'Competição',
      date: day,
      priority,
      status: m.status,
    });
    if (priority === 'A') bucket.hasPrimaryRace = true;
  }

  for (const w of weeks) {
    w.totalMinutes = Math.round(w.totalMinutes);
    w.totalLoad = Math.round(w.totalLoad);
    const acc = rpeAccumulator.get(w.startDate);
    w.avgRpe = acc && acc.count > 0 ? Number((acc.sum / acc.count).toFixed(1)) : null;
  }

  // Build summaries for each configured Matveev phase
  const phaseSummaries: MatveevPhaseSummary[] = phases.map((p) => {
    const matchingWeeks = weeks.filter((w) => w.phaseKey === p.key);
    let totalMinutes = 0;
    let totalLoad = 0;
    let completedSessions = 0;
    let primaryRaceCount = 0;
    let rpeSum = 0;
    let rpeCount = 0;

    for (const w of matchingWeeks) {
      totalMinutes += w.totalMinutes;
      totalLoad += w.totalLoad;
      completedSessions += w.completedCount + w.externalCount;
      primaryRaceCount += w.matches.filter((m) => m.priority === 'A').length;
      const acc = rpeAccumulator.get(w.startDate);
      if (acc) {
        rpeSum += acc.sum;
        rpeCount += acc.count;
      }
    }

    const weekSpan = Math.max(1, Math.round((diffDaysIso(p.startDate, p.endDate) + 1) / 7));

    return {
      key: p.key,
      label: p.label,
      shortLabel: MATVEEV_PHASE_META[p.key].shortLabel,
      startDate: p.startDate,
      endDate: p.endDate,
      focus: p.focus,
      weekCount: matchingWeeks.length || weekSpan,
      totalMinutes,
      totalLoad,
      avgRpe: rpeCount > 0 ? Number((rpeSum / rpeCount).toFixed(1)) : null,
      completedSessions,
      primaryRaceCount,
    };
  });

  // Determine active/featured week for KPIs
  const currentIdx = weeks.findIndex((w) => w.isCurrentWeek);
  const lastWithDataIdx = (() => {
    for (let i = weeks.length - 1; i >= 0; i--) {
      if (weeks[i].totalMinutes > 0 || weeks[i].totalLoad > 0) return i;
    }
    return -1;
  })();

  const activeIdx =
    currentIdx >= 0 && (weeks[currentIdx].totalMinutes > 0 || weeks[currentIdx].totalLoad > 0 || lastWithDataIdx < 0)
      ? currentIdx
      : lastWithDataIdx >= 0
        ? lastWithDataIdx
        : Math.max(0, currentIdx);

  const activeWeek = weeks[activeIdx] || null;
  const previousWeek = activeIdx > 0 ? weeks[activeIdx - 1] : null;

  const weeksWithData = weeks.filter((w) => w.totalMinutes > 0 || w.totalLoad > 0);
  const totalMissingDuration = weeks.reduce((s, w) => s + w.missingDurationCount, 0);
  const totalMissingPse = weeks.reduce((s, w) => s + w.missingPseCount, 0);

  let allRpeSum = 0;
  let allRpeCount = 0;
  for (const acc of rpeAccumulator.values()) {
    allRpeSum += acc.sum;
    allRpeCount += acc.count;
  }

  return {
    cycleStart: phaseStart,
    cycleEnd: phaseEnd,
    isSuggested,
    phases,
    weeks,
    phaseSummaries,
    targetRace: suggested.targetRace,
    kpis: {
      activeWeek,
      previousWeek,
      minutesDeltaPct:
        activeWeek && previousWeek ? deltaPct(activeWeek.totalMinutes, previousWeek.totalMinutes) : null,
      loadDeltaPct: activeWeek && previousWeek ? deltaPct(activeWeek.totalLoad, previousWeek.totalLoad) : null,
      avgWeeklyLoad: weeksWithData.length
        ? Math.round(weeksWithData.reduce((s, w) => s + w.totalLoad, 0) / weeksWithData.length)
        : null,
      avgWeeklyMinutes: weeksWithData.length
        ? Math.round(weeksWithData.reduce((s, w) => s + w.totalMinutes, 0) / weeksWithData.length)
        : null,
      avgRpe: allRpeCount > 0 ? Number((allRpeSum / allRpeCount).toFixed(1)) : null,
      activePhaseLabel: activeWeek?.phaseLabel || 'Sem ciclo definido',
      activeWeekPosition: activeWeek ? `Semana ${activeWeek.index} de ${weeks.length}` : '—',
      totalWeeks: weeks.length,
      hasAnyCompletedData: weeksWithData.length > 0,
      totalMissingDuration,
      totalMissingPse,
    },
  };
}
