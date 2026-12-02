import type { Athlete, Workout } from '../types';
import {
  calculateACWR,
  formatDate,
  getAsymmetryStatus,
  getIQRatioStatus,
  safeParseFloat,
} from '../utils';
import {
  imtpEvolutionTimeline,
  resolveImtpEntryMetrics,
} from './imtpRelativeStrength';
import { metricDateLabel, metricDay, metricTimeline } from './metricTimeline';
import { readinessForDisplay } from './readinessDisplay';
import { reassessmentSummary } from './reassessment';
import { sessionInternalLoad } from './sessionMetrics';
import { formatSorenessSummary, normalizeSorenessType } from './wellnessSoreness';

export type CompetitiveTier = 'amador' | 'base' | 'profissional' | 'elite';

export interface CalibratedLbxResult {
  score: number;
  baselineScore: number | null;
  baselineDelta: number | null;
  categoryLabel: string;
  tierLabel: string;
  pillarsCount: number;
  cmj: { value: number; date: string; target: number; score: number } | null;
  force: {
    peakForceKgf: number | null;
    relativeForce: number | null;
    date: string;
    source: 'IMTP' | 'Isométrica';
    targetRelative: number;
    score: number;
  } | null;
  vo2max: { value: number; date: string; target: number; score: number } | null;
}

const normalizeTier = (level?: string): CompetitiveTier => {
  const raw = String(level || '').toLowerCase();
  if (raw.includes('elite') || raw.includes('alta') || raw.includes('sele')) return 'elite';
  if (raw.includes('prof')) return 'profissional';
  if (raw.includes('base') || raw.includes('form') || raw.includes('sub') || raw.includes('juv')) return 'base';
  return 'amador';
};

const TIER_DISPLAY: Record<CompetitiveTier, string> = {
  amador: 'Amador / Saúde',
  base: 'Formação / Base',
  profissional: 'Competitivo / Pro',
  elite: 'Alto Rendimento',
};

const LBX_BENCHMARKS: Record<'M' | 'F', Record<CompetitiveTier, { cmj: number; relForce: number; vo2: number }>> = {
  M: {
    amador: { cmj: 42, relForce: 2.0, vo2: 48 },
    base: { cmj: 46, relForce: 2.3, vo2: 54 },
    profissional: { cmj: 54, relForce: 2.75, vo2: 60 },
    elite: { cmj: 60, relForce: 3.1, vo2: 66 },
  },
  F: {
    amador: { cmj: 32, relForce: 1.65, vo2: 42 },
    base: { cmj: 36, relForce: 1.9, vo2: 47 },
    profissional: { cmj: 43, relForce: 2.35, vo2: 54 },
    elite: { cmj: 48, relForce: 2.65, vo2: 59 },
  },
};

export function computeCalibratedLbx(athlete: Athlete): CalibratedLbxResult {
  const genderKey: 'M' | 'F' = athlete.gender === 'F' ? 'F' : 'M';
  const tier = normalizeTier(athlete.competitiveLevel);
  const bench = LBX_BENCHMARKS[genderKey][tier];
  const categoryLabel = `${genderKey === 'F' ? 'Feminino' : 'Masculino'} · ${TIER_DISPLAY[tier]}`;

  const cmjList = [...(athlete.assessments?.cmj || [])]
    .filter((c) => Number(c.height) > 0 && metricDay(c.date) !== null)
    .sort((a, b) => (metricDay(b.date)! - metricDay(a.date)!) || String(b.id || '').localeCompare(String(a.id || '')));

  const vo2List = [...(athlete.assessments?.vo2max || [])]
    .filter((v) => Number(v.vo2max) > 0 && metricDay(v.date) !== null)
    .sort((a, b) => (metricDay(b.date)! - metricDay(a.date)!) || String(b.id || '').localeCompare(String(a.id || '')));

  const imtpPoints = imtpEvolutionTimeline(athlete.assessments, athlete.weight);
  const isoList = [...(athlete.assessments?.isometricStrength || [])]
    .filter((s) => Number(s.halfSquatKgf) > 0 && metricDay(s.date) !== null)
    .sort((a, b) => (metricDay(b.date)! - metricDay(a.date)!) || String(b.id || '').localeCompare(String(a.id || '')));

  const scoreFromRatio = (value: number, target: number) =>
    Math.min(100, Math.max(20, Math.round((value / target) * 100)));

  const latestCmj = cmjList[0]
    ? {
        value: Number(cmjList[0].height),
        date: cmjList[0].date,
        target: bench.cmj,
        score: scoreFromRatio(Number(cmjList[0].height), bench.cmj),
      }
    : null;

  const latestVo2 = vo2List[0]
    ? {
        value: Number(vo2List[0].vo2max),
        date: vo2List[0].date,
        target: bench.vo2,
        score: scoreFromRatio(Number(vo2List[0].vo2max), bench.vo2),
      }
    : null;

  let latestForce: CalibratedLbxResult['force'] = null;
  const fallbackWeight = Number(athlete.weight) > 0 ? Number(athlete.weight) : 75;

  const latestImtpRaw = [...(athlete.assessments?.imtp || [])]
    .filter((i) => metricDay(i.date) !== null)
    .sort((a, b) => (metricDay(b.date)! - metricDay(a.date)!) || String(b.id || '').localeCompare(String(a.id || '')))[0];

  if (latestImtpRaw) {
    const m = resolveImtpEntryMetrics(latestImtpRaw, athlete.assessments, athlete.weight);
    const rel = m.relativeForce ?? (m.peakForceKgf && fallbackWeight > 0 ? m.peakForceKgf / fallbackWeight : null);
    if (rel && rel > 0) {
      latestForce = {
        peakForceKgf: m.peakForceKgf,
        relativeForce: rel,
        date: latestImtpRaw.date,
        source: 'IMTP',
        targetRelative: bench.relForce,
        score: scoreFromRatio(rel, bench.relForce),
      };
    }
  } else if (isoList[0]) {
    const rawForce = Number(isoList[0].halfSquatKgf);
    const kgf = rawForce > 1000 ? rawForce / 9.80665 : rawForce;
    const rel = fallbackWeight > 0 ? kgf / fallbackWeight : 0;
    if (rel > 0) {
      latestForce = {
        peakForceKgf: kgf,
        relativeForce: rel,
        date: isoList[0].date,
        source: 'Isométrica',
        targetRelative: bench.relForce,
        score: scoreFromRatio(rel, bench.relForce),
      };
    }
  }

  const currentPillars: number[] = [];
  if (latestCmj) currentPillars.push(latestCmj.score);
  if (latestForce) currentPillars.push(latestForce.score);
  if (latestVo2) currentPillars.push(latestVo2.score);

  const score = currentPillars.length
    ? Math.min(100, Math.max(0, Math.round(currentPillars.reduce((a, b) => a + b, 0) / currentPillars.length)))
    : 0;

  // Baseline comparison using matching evaluated pillars so adding a new test doesn't skew delta unfairly
  const baselinePillars: number[] = [];
  if (latestCmj && cmjList.length > 1) {
    baselinePillars.push(scoreFromRatio(Number(cmjList[cmjList.length - 1].height), bench.cmj));
  }
  if (latestForce) {
    if (imtpPoints.length > 1) {
      const firstImtp = imtpPoints.find((p) => p.relativeForce && p.relativeForce > 0);
      if (firstImtp?.relativeForce) {
        baselinePillars.push(scoreFromRatio(firstImtp.relativeForce, bench.relForce));
      }
    } else if (isoList.length > 1) {
      const firstIso = isoList[isoList.length - 1];
      const kgf = Number(firstIso.halfSquatKgf) > 1000 ? Number(firstIso.halfSquatKgf) / 9.80665 : Number(firstIso.halfSquatKgf);
      if (fallbackWeight > 0 && kgf > 0) {
        baselinePillars.push(scoreFromRatio(kgf / fallbackWeight, bench.relForce));
      }
    }
  }
  if (latestVo2 && vo2List.length > 1) {
    baselinePillars.push(scoreFromRatio(Number(vo2List[vo2List.length - 1].vo2max), bench.vo2));
  }

  let baselineScore: number | null = null;
  let baselineDelta: number | null = null;
  if (baselinePillars.length >= 1 && score > 0) {
    // Compare only against same number of earliest points when at least 1 pillar has history
    const matchedCurrent: number[] = [];
    if (latestCmj && cmjList.length > 1) matchedCurrent.push(latestCmj.score);
    if (latestForce && (imtpPoints.length > 1 || isoList.length > 1)) matchedCurrent.push(latestForce.score);
    if (latestVo2 && vo2List.length > 1) matchedCurrent.push(latestVo2.score);
    if (matchedCurrent.length === baselinePillars.length && matchedCurrent.length > 0) {
      baselineScore = Math.round(baselinePillars.reduce((a, b) => a + b, 0) / baselinePillars.length);
      const currSubScore = Math.round(matchedCurrent.reduce((a, b) => a + b, 0) / matchedCurrent.length);
      baselineDelta = currSubScore - baselineScore;
    }
  }

  const tierLabel =
    score >= 88
      ? 'Referência na categoria'
      : score >= 74
      ? 'Zona competitiva'
      : score >= 58
      ? 'Em consolidação'
      : score > 0
      ? 'Base em construção'
      : 'Sem avaliações';

  return {
    score,
    baselineScore,
    baselineDelta,
    categoryLabel,
    tierLabel,
    pillarsCount: currentPillars.length,
    cmj: latestCmj,
    force: latestForce,
    vo2max: latestVo2,
  };
}

export interface SymmetryAndBodySummary {
  isometric: {
    date: string;
    quadR: number;
    quadL: number;
    hamR: number;
    hamL: number;
    quadAsymmetry: { value: number; status: string };
    hamAsymmetry: { value: number; status: string };
    iqRight: { ratio: number; status: string };
    iqLeft: { ratio: number; status: string };
    overallStatus: 'Equilibrado' | 'Atenção' | 'Desequilíbrio';
  } | null;
  bioimpedance: {
    date: string;
    weight: number | null;
    fatPercentage: number | null;
    muscleMass: number | null;
    fatDelta: number | null;
    muscleDelta: number | null;
  } | null;
}

export function computeSymmetryAndBodySummary(athlete: Athlete): SymmetryAndBodySummary {
  const isoList = [...(athlete.assessments?.isometricStrength || [])]
    .filter(
      (s) =>
        metricDay(s.date) !== null &&
        (Number(s.quadricepsR) > 0 ||
          Number(s.quadricepsL) > 0 ||
          Number(s.hamstringsR) > 0 ||
          Number(s.hamstringsL) > 0),
    )
    .sort((a, b) => (metricDay(b.date)! - metricDay(a.date)!) || String(b.id || '').localeCompare(String(a.id || '')));

  let isometric: SymmetryAndBodySummary['isometric'] = null;
  if (isoList[0]) {
    const s = isoList[0];
    const quadR = Number(s.quadricepsR) || 0;
    const quadL = Number(s.quadricepsL) || 0;
    const hamR = Number(s.hamstringsR) || 0;
    const hamL = Number(s.hamstringsL) || 0;
    const quadAsymmetry = getAsymmetryStatus(quadR, quadL);
    const hamAsymmetry = getAsymmetryStatus(hamR, hamL);
    const iqRight = getIQRatioStatus(hamR, quadR);
    const iqLeft = getIQRatioStatus(hamL, quadL);

    const hasRisk =
      quadAsymmetry.value > 15 ||
      hamAsymmetry.value > 15 ||
      (quadR > 0 && iqRight.status === 'Desequilíbrio') ||
      (quadL > 0 && iqLeft.status === 'Desequilíbrio');
    const hasWarn =
      quadAsymmetry.value > 10 ||
      hamAsymmetry.value > 10 ||
      (quadR > 0 && iqRight.status === 'Atenção') ||
      (quadL > 0 && iqLeft.status === 'Atenção');

    isometric = {
      date: s.date,
      quadR,
      quadL,
      hamR,
      hamL,
      quadAsymmetry: { value: quadAsymmetry.value, status: quadAsymmetry.status },
      hamAsymmetry: { value: hamAsymmetry.value, status: hamAsymmetry.status },
      iqRight: { ratio: iqRight.ratio, status: iqRight.status },
      iqLeft: { ratio: iqLeft.ratio, status: iqLeft.status },
      overallStatus: hasRisk ? 'Desequilíbrio' : hasWarn ? 'Atenção' : 'Equilibrado',
    };
  }

  const bioList = [...(athlete.assessments?.bioimpedance || [])]
    .filter((b) => metricDay(b.date) !== null)
    .sort((a, b) => (metricDay(b.date)! - metricDay(a.date)!) || String(b.id || '').localeCompare(String(a.id || '')));

  let bioimpedance: SymmetryAndBodySummary['bioimpedance'] = null;
  if (bioList[0]) {
    const curr = bioList[0];
    const prev = bioList[1];
    const fat = Number(curr.fatPercentage) > 0 ? Number(curr.fatPercentage) : null;
    const muscle = Number(curr.muscleMass) > 0 ? Number(curr.muscleMass) : null;
    const weight = Number(curr.weight) > 0 ? Number(curr.weight) : null;
    const prevFat = prev && Number(prev.fatPercentage) > 0 ? Number(prev.fatPercentage) : null;
    const prevMuscle = prev && Number(prev.muscleMass) > 0 ? Number(prev.muscleMass) : null;

    bioimpedance = {
      date: curr.date,
      weight,
      fatPercentage: fat,
      muscleMass: muscle,
      fatDelta: fat !== null && prevFat !== null ? Number((fat - prevFat).toFixed(1)) : null,
      muscleDelta: muscle !== null && prevMuscle !== null ? Number((muscle - prevMuscle).toFixed(1)) : null,
    };
  }

  return { isometric, bioimpedance };
}

export interface AdherenceAndLoadTrend {
  adherencePct: number | null;
  completed28d: number;
  eligible28d: number;
  activeStreakDays: number;
  daysSinceLastActivity: number | null;
  weeklyLoadDeltaPct: number | null;
  avg4WeekLoad: number | null;
  isRetentionRisk: boolean;
}

export function computeAdherenceAndLoadTrend(athlete: Athlete, today: string): AdherenceAndLoadTrend {
  const todayMs = metricDay(today);
  if (todayMs === null) {
    return {
      adherencePct: null,
      completed28d: 0,
      eligible28d: 0,
      activeStreakDays: 0,
      daysSinceLastActivity: null,
      weeklyLoadDeltaPct: null,
      avg4WeekLoad: null,
      isRetentionRisk: false,
    };
  }

  const start28Ms = todayMs - 27 * 86400000;
  const workouts28 = (athlete.workouts || []).filter((w) => {
    const d = metricDay(w.date);
    return d !== null && d >= start28Ms && d <= todayMs;
  });
  const completed28d = workouts28.filter((w) => w.status === 'completed').length;
  const eligible28d = workouts28.filter(
    (w) => w.status === 'completed' || w.status === 'missed' || metricDay(w.date)! <= todayMs,
  ).length;
  const adherencePct = eligible28d > 0 ? Math.round((completed28d / eligible28d) * 100) : null;

  // Active engagement days: wellness check-ins, completed workouts, external sessions
  const activeDays = new Set<number>();
  for (const w of athlete.wellness || []) {
    const d = metricDay(w.date);
    if (d !== null && d <= todayMs) activeDays.add(d);
  }
  for (const wk of athlete.workouts || []) {
    if (wk.status === 'completed') {
      const d = metricDay(wk.date);
      if (d !== null && d <= todayMs) activeDays.add(d);
    }
  }
  for (const es of athlete.externalSessions || []) {
    const d = metricDay(es.date);
    if (d !== null && d <= todayMs) activeDays.add(d);
  }

  const sortedActive = [...activeDays].sort((a, b) => b - a);
  const daysSinceLastActivity = sortedActive.length > 0 ? Math.round((todayMs - sortedActive[0]) / 86400000) : null;

  // Consecutive days streak ending today or yesterday
  let activeStreakDays = 0;
  if (sortedActive.length > 0) {
    let cursor = sortedActive[0] === todayMs || sortedActive[0] === todayMs - 86400000 ? sortedActive[0] : -1;
    while (cursor > 0 && activeDays.has(cursor)) {
      activeStreakDays++;
      cursor -= 86400000;
    }
  }

  // Weekly load vs previous 4-week weekly average
  const offset = (new Date(todayMs).getUTCDay() + 6) % 7;
  const currentWeekStart = todayMs - offset * 86400000;
  const allSessions = [
    ...(athlete.workouts || []).filter((w) => w.status === 'completed'),
    ...(athlete.externalSessions || []),
  ];

  const sumLoadInRange = (from: number, to: number) => {
    const loads = allSessions
      .filter((s) => {
        const d = metricDay(s.date);
        return d !== null && d >= from && d <= to;
      })
      .map(sessionInternalLoad)
      .filter((v): v is number => v !== null);
    return loads.length > 0 ? loads.reduce((a, b) => a + b, 0) : null;
  };

  const currentWeekLoad = sumLoadInRange(currentWeekStart, todayMs);
  const priorWeeks: number[] = [];
  for (let i = 1; i <= 4; i++) {
    const wStart = currentWeekStart - i * 7 * 86400000;
    const wEnd = wStart + 6 * 86400000;
    const wLoad = sumLoadInRange(wStart, wEnd);
    if (wLoad !== null && wLoad > 0) priorWeeks.push(wLoad);
  }
  const avg4WeekLoad = priorWeeks.length > 0 ? Math.round(priorWeeks.reduce((a, b) => a + b, 0) / priorWeeks.length) : null;
  const weeklyLoadDeltaPct =
    currentWeekLoad !== null && avg4WeekLoad !== null && avg4WeekLoad > 0
      ? Math.round(((currentWeekLoad - avg4WeekLoad) / avg4WeekLoad) * 100)
      : null;

  const hasAnyPlan = (athlete.workouts || []).length > 0 || (athlete.wellness || []).length > 0;
  const isRetentionRisk =
    hasAnyPlan && ((daysSinceLastActivity !== null && daysSinceLastActivity >= 5) || (adherencePct !== null && adherencePct < 60 && eligible28d >= 3));

  return {
    adherencePct,
    completed28d,
    eligible28d,
    activeStreakDays,
    daysSinceLastActivity,
    weeklyLoadDeltaPct,
    avg4WeekLoad,
    isRetentionRisk,
  };
}

export interface PersonalRecordItem {
  id: string;
  label: string;
  bestValue: string;
  date: string;
  isLatestRecord: boolean;
  improvementLabel: string | null;
}

export function computePersonalRecords(athlete: Athlete): PersonalRecordItem[] {
  const items: PersonalRecordItem[] = [];

  // 1. IMTP Peak Force
  const imtpPoints = imtpEvolutionTimeline(athlete.assessments, athlete.weight).filter(
    (p) => p.peakForceKgf !== null && p.peakForceKgf > 0,
  );
  if (imtpPoints.length > 0) {
    const best = [...imtpPoints].sort((a, b) => (b.peakForceKgf ?? 0) - (a.peakForceKgf ?? 0))[0];
    const latest = imtpPoints[imtpPoints.length - 1];
    const first = imtpPoints[0];
    const diffPct =
      imtpPoints.length > 1 && first.peakForceKgf
        ? ((best.peakForceKgf! - first.peakForceKgf) / first.peakForceKgf) * 100
        : null;
    items.push({
      id: 'imtp-peak',
      label: 'Força Máxima (IMTP)',
      bestValue: `${best.peakForceKgf!.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kgf`,
      date: formatDate(best.date),
      isLatestRecord: latest.time === best.time,
      improvementLabel: diffPct !== null && diffPct > 0.4 ? `+${diffPct.toFixed(1)}% vs. início` : null,
    });
  }

  // 2. CMJ
  const cmjPoints = metricTimeline(
    (athlete.assessments?.cmj || []).map((c) => ({ date: c.date, value: Number(c.height) })),
  );
  if (cmjPoints.length > 0) {
    const best = [...cmjPoints].sort((a, b) => b.value - a.value)[0];
    const latest = cmjPoints[cmjPoints.length - 1];
    const first = cmjPoints[0];
    const diffCm = cmjPoints.length > 1 ? best.value - first.value : null;
    items.push({
      id: 'cmj-height',
      label: 'Salto Vertical (CMJ)',
      bestValue: `${best.value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} cm`,
      date: metricDateLabel(best.time, true),
      isLatestRecord: latest.time === best.time,
      improvementLabel: diffCm !== null && diffCm > 0.2 ? `+${diffCm.toFixed(1)} cm vs. início` : null,
    });
  }

  // 3. RSI Drop Jump
  const rsiPoints = metricTimeline(
    (athlete.assessments?.dropJump || []).map((d) => ({ date: d.date, value: Number(d.rsi) })),
  );
  if (rsiPoints.length > 0) {
    const best = [...rsiPoints].sort((a, b) => b.value - a.value)[0];
    const latest = rsiPoints[rsiPoints.length - 1];
    const first = rsiPoints[0];
    const diffPct = rsiPoints.length > 1 && first.value > 0 ? ((best.value - first.value) / first.value) * 100 : null;
    items.push({
      id: 'dj-rsi',
      label: 'Força Reativa (RSI)',
      bestValue: best.value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      date: metricDateLabel(best.time, true),
      isLatestRecord: latest.time === best.time,
      improvementLabel: diffPct !== null && diffPct > 0.5 ? `+${diffPct.toFixed(1)}% vs. início` : null,
    });
  }

  // 4. VO2max
  const vo2Points = metricTimeline(
    (athlete.assessments?.vo2max || []).map((v) => ({ date: v.date, value: Number(v.vo2max) })),
  );
  if (vo2Points.length > 0) {
    const best = [...vo2Points].sort((a, b) => b.value - a.value)[0];
    const latest = vo2Points[vo2Points.length - 1];
    const first = vo2Points[0];
    const diffVal = vo2Points.length > 1 ? best.value - first.value : null;
    items.push({
      id: 'vo2max',
      label: 'VO₂máx',
      bestValue: `${best.value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ml/kg/min`,
      date: metricDateLabel(best.time, true),
      isLatestRecord: latest.time === best.time,
      improvementLabel: diffVal !== null && diffVal > 0.2 ? `+${diffVal.toFixed(1)} ml/kg/min` : null,
    });
  }

  return items;
}

export interface RosterTriageRow {
  athlete: Athlete;
  id: string;
  name: string;
  dob: string;
  photoUrl?: string;
  esporte: string;
  acute: number;
  chronic: number;
  acwr: number | null;
  status: string;
  statusColor: string;
  readiness: number | null;
  readinessDisplay: string;
  isLowReadinessToday: boolean;
  hasWellnessToday: boolean;
  hasSymptomPainToday: boolean;
  hasHighAcwr: boolean;
  isCriticalAlertToday: boolean;
  hasScheduledToday: boolean;
  hasCompletedToday: boolean;
  hasExternalToday: boolean;
  requiresCheckinToday: boolean;
  isMissingCheckinToday: boolean;
  pendingRpeCount: number;
  reassessmentStatus: 'overdue' | 'today' | 'upcoming' | 'undefined' | 'future';
  reassessmentMessage: string;
  adherencePct: number | null;
  daysSinceLastActivity: number | null;
  isRetentionRisk: boolean;
  sono: string;
  triageSummary: string[];
  obs: string;
}

export function computeCoachRosterTriage(
  athletes: Athlete[],
  today: string,
): {
  rows: RosterTriageRow[];
  counts: {
    all: number;
    criticalAlerts: number;
    missingCheckin: number;
    scheduledToday: number;
    completedToday: number;
    reassessmentDue: number;
    retentionRisk: number;
    elite: number;
  };
} {
  const counts = {
    all: athletes.length,
    criticalAlerts: 0,
    missingCheckin: 0,
    scheduledToday: 0,
    completedToday: 0,
    reassessmentDue: 0,
    retentionRisk: 0,
    elite: 0,
  };

  const rows: RosterTriageRow[] = athletes.map((ath) => {
    const workouts = ath.workouts || [];
    const external = ath.externalSessions || [];
    const computedAcwr = calculateACWR(workouts, external, today);
    const acute = Math.round(computedAcwr.acute);
    const chronic = Math.round(computedAcwr.chronic);
    const acwr = computedAcwr.ratio;
    const status = computedAcwr.status.toUpperCase();
    const statusColor =
      acwr === null
        ? 'bg-slate-100 text-slate-600 border-slate-300'
        : acwr > 1.3
        ? 'bg-orange-100 text-orange-800 border-orange-300'
        : acwr < 0.8
        ? 'bg-amber-100 text-amber-800 border-amber-300'
        : 'bg-emerald-100 text-emerald-800 border-emerald-300';

    const todayWellRaw = (ath.wellness || []).find((w) => w.date && w.date.startsWith(today));
    const todayWell = todayWellRaw ? readinessForDisplay(todayWellRaw) : undefined;
    const readiness =
      todayWell && todayWell.readinessScore !== undefined ? todayWell.readinessScore : null;
    const readinessDisplay = readiness !== null ? `${readiness}%` : '—';
    const isLowReadinessToday = readiness !== null && readiness < 50;
    const hasSymptomPainToday =
      !!todayWell &&
      (Number(todayWell.soreness) || 0) > 0 &&
      normalizeSorenessType(todayWell.sorenessType) === 'symptom';
    const hasHighAcwr = acwr !== null && acwr > 1.3;
    const isCriticalAlertToday = isLowReadinessToday || hasSymptomPainToday || hasHighAcwr;

    const todayWorkouts = workouts.filter((wk) => wk.date && wk.date.startsWith(today));
    const hasScheduledToday = todayWorkouts.length > 0;
    const hasActiveWorkoutToday = todayWorkouts.some((wk) => wk.status !== 'missed');
    const hasCompletedToday = todayWorkouts.some((wk) => wk.status === 'completed');
    const hasExternalToday = external.some((s) => s.date && s.date.startsWith(today));
    const requiresCheckinToday = hasActiveWorkoutToday || hasExternalToday;
    const isMissingCheckinToday = requiresCheckinToday && !todayWell;

    const recentCompleted = [
      ...workouts.filter((w) => w.status === 'completed'),
      ...external,
    ];
    const pendingRpeCount = recentCompleted.filter(
      (s) => s.rpe === undefined || s.rpe === null || !Number.isFinite(Number(s.rpe)) || !(Number(s.durationMinutes) > 0),
    ).length;

    const reSummary = reassessmentSummary(ath, today);
    const adherence = computeAdherenceAndLoadTrend(ath, today);

    const sono = (() => {
      if (!todayWell) return '—';
      if (todayWell.sleepHoursFormatted) return todayWell.sleepHoursFormatted;
      if (todayWell.sleep !== undefined && todayWell.sleep !== null) {
        const s = safeParseFloat(todayWell.sleep);
        if (!isNaN(s)) {
          const h = Math.floor(s);
          const m = Math.round((s - h) * 60);
          return m === 0 ? `${h}h` : `${h}h ${m}m`;
        }
      }
      return '—';
    })();

    const triageSummary: string[] = [];
    if (hasSymptomPainToday && todayWell) {
      const painText = formatSorenessSummary(todayWell);
      triageSummary.push(`Dor Sintoma (${todayWell.soreness}/10)${painText ? ` · ${painText.replace('Dor Sintoma • ', '')}` : ''}`);
    }
    if (isLowReadinessToday && readiness !== null) {
      triageSummary.push(`Prontidão baixa (${readiness}%)`);
    }
    if (isMissingCheckinToday) {
      triageSummary.push('Sem check-in hoje');
    }
    if (pendingRpeCount > 0) {
      triageSummary.push(`${pendingRpeCount} PSE pendente${pendingRpeCount > 1 ? 's' : ''}`);
    }
    if (reSummary.status === 'overdue' || reSummary.status === 'today') {
      triageSummary.push(reSummary.message);
    }
    if (adherence.isRetentionRisk) {
      triageSummary.push(
        adherence.daysSinceLastActivity !== null && adherence.daysSinceLastActivity >= 5
          ? `Inativo há ${adherence.daysSinceLastActivity}d`
          : `Adesão ${adherence.adherencePct ?? 0}%`,
      );
    }

    if (ath.competitiveLevel === 'elite') counts.elite++;
    if (isCriticalAlertToday) counts.criticalAlerts++;
    if (isMissingCheckinToday) counts.missingCheckin++;
    if (hasScheduledToday) counts.scheduledToday++;
    if (hasCompletedToday) counts.completedToday++;
    if (reSummary.status === 'overdue' || reSummary.status === 'today' || reSummary.status === 'upcoming') {
      counts.reassessmentDue++;
    }
    if (adherence.isRetentionRisk) counts.retentionRisk++;

    return {
      athlete: ath,
      id: ath.id,
      name: ath.name,
      dob: ath.dob,
      photoUrl: ath.photoUrl,
      esporte: ath.modality || 'Geral',
      acute,
      chronic,
      acwr,
      status,
      statusColor,
      readiness,
      readinessDisplay,
      isLowReadinessToday,
      hasWellnessToday: !!todayWell,
      hasSymptomPainToday,
      hasHighAcwr,
      isCriticalAlertToday,
      hasScheduledToday,
      hasCompletedToday,
      hasExternalToday,
      requiresCheckinToday,
      isMissingCheckinToday,
      pendingRpeCount,
      reassessmentStatus: reSummary.status,
      reassessmentMessage: reSummary.message,
      adherencePct: adherence.adherencePct,
      daysSinceLastActivity: adherence.daysSinceLastActivity,
      isRetentionRisk: adherence.isRetentionRisk,
      sono,
      triageSummary,
      obs: triageSummary.length > 0 ? triageSummary.join(' · ') : ath.injuryHistory || 'Monitorado em dia',
    };
  });

  rows.sort((a, b) => {
    const priority = (r: RosterTriageRow) =>
      (r.hasSymptomPainToday ? 40 : 0) +
      (r.isLowReadinessToday ? 30 : 0) +
      (r.hasHighAcwr ? 20 : 0) +
      (r.reassessmentStatus === 'overdue' ? 10 : 0) +
      (r.isRetentionRisk ? 5 : 0);
    const diff = priority(b) - priority(a);
    if (diff !== 0) return diff;
    return (b.acwr ?? -1) - (a.acwr ?? -1);
  });

  return { rows, counts };
}

export interface GoalProgressItem {
  id: string;
  label: string;
  currentDisplay: string;
  targetDisplay: string;
  progressPct: number;
  achieved: boolean;
  note: string;
}

export interface ExecutiveSummaryData {
  periodDays: 30 | 90;
  adherencePct: number | null;
  completedWorkouts: number;
  plannedWorkouts: number;
  avgReadiness: number | null;
  totalLoadUa: number;
  lbx: CalibratedLbxResult;
  symmetry: SymmetryAndBodySummary;
  records: PersonalRecordItem[];
  goalProgress: GoalProgressItem[];
  cmjEvolution: { first: number; latest: number; delta: number; firstDate: string; latestDate: string } | null;
  imtpEvolution: { first: number; latest: number; delta: number; firstDate: string; latestDate: string } | null;
}

export function buildExecutiveSummaryData(
  athlete: Athlete,
  today: string,
  periodDays: 30 | 90 = 90,
): ExecutiveSummaryData {
  const todayMs = metricDay(today)!;
  const startMs = todayMs - (periodDays - 1) * 86400000;

  const periodWorkouts = (athlete.workouts || []).filter((w) => {
    const d = metricDay(w.date);
    return d !== null && d >= startMs && d <= todayMs;
  });
  const completedWorkouts = periodWorkouts.filter((w) => w.status === 'completed').length;
  const plannedWorkouts = periodWorkouts.length;
  const adherencePct = plannedWorkouts > 0 ? Math.round((completedWorkouts / plannedWorkouts) * 100) : null;

  const periodWellness = (athlete.wellness || [])
    .filter((w) => {
      const d = metricDay(w.date);
      return d !== null && d >= startMs && d <= todayMs;
    })
    .map(readinessForDisplay)
    .filter((w) => typeof w.readinessScore === 'number' && Number.isFinite(w.readinessScore));

  const avgReadiness =
    periodWellness.length > 0
      ? Math.round(
          periodWellness.reduce((sum, w) => sum + (w.readinessScore || 0), 0) / periodWellness.length,
        )
      : null;

  const periodSessions = [
    ...periodWorkouts.filter((w) => w.status === 'completed'),
    ...(athlete.externalSessions || []).filter((s) => {
      const d = metricDay(s.date);
      return d !== null && d >= startMs && d <= todayMs;
    }),
  ];
  const totalLoadUa = Math.round(
    periodSessions
      .map(sessionInternalLoad)
      .filter((n): n is number => n !== null)
      .reduce((a, b) => a + b, 0),
  );

  const cmjHist = metricTimeline(
    (athlete.assessments?.cmj || []).map((c) => ({ date: c.date, value: Number(c.height) })),
  );
  const cmjEvolution =
    cmjHist.length >= 2
      ? {
          first: cmjHist[0].value,
          latest: cmjHist[cmjHist.length - 1].value,
          delta: Number((cmjHist[cmjHist.length - 1].value - cmjHist[0].value).toFixed(1)),
          firstDate: metricDateLabel(cmjHist[0].time, true),
          latestDate: metricDateLabel(cmjHist[cmjHist.length - 1].time, true),
        }
      : null;

  const imtpHist = imtpEvolutionTimeline(athlete.assessments, athlete.weight).filter(
    (p) => p.peakForceKgf !== null && p.peakForceKgf > 0,
  );
  const imtpEvolution =
    imtpHist.length >= 2
      ? {
          first: imtpHist[0].peakForceKgf!,
          latest: imtpHist[imtpHist.length - 1].peakForceKgf!,
          delta: Number((imtpHist[imtpHist.length - 1].peakForceKgf! - imtpHist[0].peakForceKgf!).toFixed(1)),
          firstDate: formatDate(imtpHist[0].date),
          latestDate: formatDate(imtpHist[imtpHist.length - 1].date),
        }
      : null;

  return {
    periodDays,
    adherencePct,
    completedWorkouts,
    plannedWorkouts,
    avgReadiness,
    totalLoadUa,
    lbx: computeCalibratedLbx(athlete),
    symmetry: computeSymmetryAndBodySummary(athlete),
    records: computePersonalRecords(athlete),
    goalProgress: computeGoalProgress(athlete, today),
    cmjEvolution,
    imtpEvolution,
  };
}

export function buildTriageReminderMessage(row: RosterTriageRow): string {
  const firstName = (row.name || 'Atleta').trim().split(' ')[0];
  if (row.hasSymptomPainToday) {
    return `Olá, ${firstName}! Vi seu registro de dor sintoma na Prontidão de hoje. Como está agora antes do treino? Podemos ajustar a sessão para proteger sua recuperação.`;
  }
  if (row.isLowReadinessToday) {
    return `Olá, ${firstName}! Sua Prontidão hoje marcou ${row.readinessDisplay}. Me avise como está se sentindo para adaptarmos volume e intensidade com segurança.`;
  }
  if (row.isMissingCheckinToday) {
    return `Olá, ${firstName}! Tudo bem? Passando para lembrar do seu check-in rápido de Prontidão de hoje no LB Performance antes do treino.`;
  }
  if (row.pendingRpeCount > 0) {
    return `Olá, ${firstName}! Vi que você concluiu seu treino, mas faltou registrar a PSE e a duração. Leva 10 segundos no app e ajuda muito no controle da sua carga!`;
  }
  if (row.isRetentionRisk) {
    return `Olá, ${firstName}! Sentimos sua falta nos registros desta semana no LB Performance. Está tudo certo com a rotina? Se precisar ajustar os horários ou treinos, me chama!`;
  }
  if (row.reassessmentStatus === 'overdue' || row.reassessmentStatus === 'today') {
    return `Olá, ${firstName}! Chegou o momento da sua reavaliação física para compararmos sua evolução. Vamos alinhar o melhor dia e horário?`;
  }
  if (row.requiresCheckinToday) {
    return `Olá, ${firstName}! Tudo certo para o treino de hoje no LB Performance? Qualquer ajuste que precisar, me avise!`;
  }
  return `Olá, ${firstName}! Tudo bem? Passando para saber como você está hoje. Se fizer alguma sessão externa, lembre de registrar sua Prontidão e a PSE no LB Performance!`;
}

export function computeGoalProgress(athlete: Athlete, today: string): GoalProgressItem[] {
  const targets = athlete.performanceTargets;
  if (!targets) return [];
  const items: GoalProgressItem[] = [];
  const lbx = computeCalibratedLbx(athlete);
  const sym = computeSymmetryAndBodySummary(athlete);
  const adh = computeAdherenceAndLoadTrend(athlete, today);

  if (Number(targets.cmjTargetCm) > 0) {
    const target = Number(targets.cmjTargetCm);
    const current = lbx.cmj?.value ?? null;
    const pct = current !== null ? Math.min(100, Math.max(0, Math.round((current / target) * 100))) : 0;
    const achieved = current !== null && current >= target;
    items.push({
      id: 'goal-cmj',
      label: 'Salto Vertical (CMJ)',
      currentDisplay: current !== null ? `${current.toFixed(1)} cm` : 'Sem avaliação',
      targetDisplay: `${target.toFixed(1)} cm`,
      progressPct: pct,
      achieved,
      note:
        current === null
          ? 'Registre um CMJ para acompanhar'
          : achieved
          ? 'Meta atingida!'
          : `Faltam ${(target - current).toFixed(1)} cm`,
    });
  }

  if (Number(targets.imtpRelTargetKgfKg) > 0) {
    const target = Number(targets.imtpRelTargetKgfKg);
    const current = lbx.force?.relativeForce ?? null;
    const pct = current !== null ? Math.min(100, Math.max(0, Math.round((current / target) * 100))) : 0;
    const achieved = current !== null && current >= target;
    items.push({
      id: 'goal-imtp-rel',
      label: 'Força Relativa (IMTP)',
      currentDisplay: current !== null ? `${current.toFixed(2)} kgf/kg` : 'Sem avaliação',
      targetDisplay: `${target.toFixed(2)} kgf/kg`,
      progressPct: pct,
      achieved,
      note:
        current === null
          ? 'Registre força máxima + peso'
          : achieved
          ? 'Meta atingida!'
          : `Faltam ${(target - current).toFixed(2)} kgf/kg`,
    });
  }

  if (Number(targets.adherenceTargetPct) > 0) {
    const target = Math.min(100, Math.max(10, Number(targets.adherenceTargetPct)));
    const current = adh.adherencePct;
    const pct = current !== null ? Math.min(100, Math.max(0, Math.round((current / target) * 100))) : 0;
    const achieved = current !== null && current >= target;
    items.push({
      id: 'goal-adherence',
      label: 'Adesão (28 dias)',
      currentDisplay: current !== null ? `${current}%` : 'Sem histórico',
      targetDisplay: `${target}%`,
      progressPct: pct,
      achieved,
      note:
        current === null
          ? 'Aguardando treinos no período'
          : achieved
          ? 'Meta atingida!'
          : `${adh.completed28d} de ${adh.eligible28d} treinos concluídos`,
    });
  }

  if (Number(targets.maxAsymmetryPct) > 0) {
    const target = Number(targets.maxAsymmetryPct);
    const current = sym.isometric
      ? Math.max(sym.isometric.quadAsymmetry.value, sym.isometric.hamAsymmetry.value)
      : null;
    const achieved = current !== null && current <= target;
    const pct =
      current === null
        ? 0
        : achieved
        ? 100
        : Math.max(10, Math.min(95, Math.round((target / Math.max(current, 0.1)) * 100)));
    items.push({
      id: 'goal-asymmetry',
      label: 'Assimetria Máxima D/E',
      currentDisplay: current !== null ? `${current.toFixed(1)}%` : 'Sem isométrica',
      targetDisplay: `≤ ${target.toFixed(1)}%`,
      progressPct: pct,
      achieved,
      note:
        current === null
          ? 'Registre avaliação isométrica bilateral'
          : achieved
          ? 'Dentro da faixa segura'
          : `${(current - target).toFixed(1)} pp acima do alvo`,
    });
  }

  if (Number(targets.targetFatPct) > 0) {
    const target = Number(targets.targetFatPct);
    const current = sym.bioimpedance?.fatPercentage ?? null;
    const achieved = current !== null && current <= target;
    const pct =
      current === null
        ? 0
        : achieved
        ? 100
        : Math.max(10, Math.min(95, Math.round((target / Math.max(current, 0.1)) * 100)));
    items.push({
      id: 'goal-fat',
      label: '% Gordura Corporal',
      currentDisplay: current !== null ? `${current.toFixed(1)}%` : 'Sem bioimpedância',
      targetDisplay: `≤ ${target.toFixed(1)}%`,
      progressPct: pct,
      achieved,
      note:
        current === null
          ? 'Registre bioimpedância'
          : achieved
          ? 'Meta atingida!'
          : `${(current - target).toFixed(1)} pp acima do alvo`,
    });
  }

  return items;
}

export interface PostWorkoutFeedbackData {
  sessionLoadUa: number;
  rpe: number;
  durationMinutes: number;
  avgHistoricalLoadUa: number | null;
  vsAveragePct: number | null;
  weekCompleted: number;
  weekScheduled: number;
  weekTotalLoadUa: number;
  adherence28dPct: number | null;
  activeStreakDays: number;
  guidanceMessage: string;
}

export function computePostWorkoutFeedback(
  athlete: Athlete,
  completedWorkout: Workout,
  today: string,
): PostWorkoutFeedbackData {
  const durationMinutes = Math.max(1, Math.round(Number(completedWorkout.durationMinutes) || 0));
  const rpe = Math.max(0, Math.min(10, Number(completedWorkout.rpe) || 0));
  const sessionLoadUa = Math.round(rpe * durationMinutes);

  const mergedWorkouts = [
    ...(athlete.workouts || []).filter((w) => w.id !== completedWorkout.id),
    completedWorkout,
  ];
  const updatedAthlete: Athlete = {
    ...athlete,
    workouts: mergedWorkouts,
  };

  const adh = computeAdherenceAndLoadTrend(updatedAthlete, today);
  const todayMs = metricDay(today) ?? Date.now();
  const dayOffset = (new Date(todayMs).getUTCDay() + 6) % 7;
  const weekStartMs = todayMs - dayOffset * 86400000;

  const weekWorkouts = mergedWorkouts.filter((w) => {
    const d = metricDay(w.date);
    return d !== null && d >= weekStartMs && d <= todayMs;
  });
  const weekCompleted = weekWorkouts.filter((w) => w.status === 'completed').length;
  const weekScheduled = weekWorkouts.length;

  const weekExternal = (athlete.externalSessions || []).filter((s) => {
    const d = metricDay(s.date);
    return d !== null && d >= weekStartMs && d <= todayMs;
  });
  const weekTotalLoadUa = Math.round(
    [...weekWorkouts.filter((w) => w.status === 'completed'), ...weekExternal]
      .map(sessionInternalLoad)
      .filter((v): v is number => v !== null)
      .reduce((a, b) => a + b, 0),
  );

  const priorLoads = (athlete.workouts || [])
    .filter((w) => w.id !== completedWorkout.id && w.status === 'completed')
    .map(sessionInternalLoad)
    .filter((v): v is number => v !== null && v > 0);
  const avgHistoricalLoadUa =
    priorLoads.length > 0 ? Math.round(priorLoads.reduce((a, b) => a + b, 0) / priorLoads.length) : null;
  const vsAveragePct =
    avgHistoricalLoadUa && avgHistoricalLoadUa > 0
      ? Math.round(((sessionLoadUa - avgHistoricalLoadUa) / avgHistoricalLoadUa) * 100)
      : null;

  const guidanceMessage =
    rpe >= 8
      ? 'Sessão de alta intensidade registrada! Priorize hidratação, proteína pós-treino e uma boa noite de sono hoje.'
      : rpe >= 5
      ? 'Excelente ritmo esportivo! Carga bem dosada para consolidar adaptação sem sobrecarga excessiva.'
      : 'Sessão leve/técnica concluída! Ótima para manter consistência e favorecer a recuperação.';

  return {
    sessionLoadUa,
    rpe,
    durationMinutes,
    avgHistoricalLoadUa,
    vsAveragePct,
    weekCompleted,
    weekScheduled,
    weekTotalLoadUa,
    adherence28dPct: adh.adherencePct,
    activeStreakDays: adh.activeStreakDays,
    guidanceMessage,
  };
}

export interface OnboardingStep {
  id: 'readiness' | 'workout' | 'assessment' | 'install';
  title: string;
  description: string;
  done: boolean;
}

export function computeAthleteOnboardingChecklist(
  athlete: Athlete,
  isAppInstalled: boolean,
): OnboardingStep[] {
  const hasWellness = (athlete.wellness || []).length > 0;
  const hasCompletedWorkout = (athlete.workouts || []).some((w) => w.status === 'completed');
  const a = athlete.assessments || ({} as Athlete['assessments']);
  const hasAnyAssessment =
    (a.cmj?.length || 0) +
      (a.imtp?.length || 0) +
      (a.isometricStrength?.length || 0) +
      (a.dropJump?.length || 0) +
      (a.bioimpedance?.length || 0) +
      (a.vo2max?.length || 0) +
      (a.speed?.length || 0) >
    0;

  return [
    {
      id: 'readiness',
      title: 'Registrar 1ª Prontidão',
      description: 'Leva 20 segundos antes de treinar e ajusta a carga com segurança.',
      done: hasWellness,
    },
    {
      id: 'workout',
      title: 'Concluir 1º treino e informar PSE',
      description: 'Inicie o treino prescrito e confirme a PSE ao finalizar.',
      done: hasCompletedWorkout,
    },
    {
      id: 'assessment',
      title: 'Conhecer suas métricas base',
      description: 'Acompanhe força, salto e simetria assim que sua 1ª avaliação for lançada.',
      done: hasAnyAssessment,
    },
    {
      id: 'install',
      title: 'Instalar o app na tela inicial',
      description: 'Acesso instantâneo em tela cheia no Android ou iPhone.',
      done: isAppInstalled,
    },
  ];
}
