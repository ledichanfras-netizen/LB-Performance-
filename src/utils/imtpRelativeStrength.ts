import type { Athlete, Imtp } from '../types';
import { imtpValue } from './imtpAnalysis';
import { metricDay } from './metricTimeline';

export type ImtpWeightSource =
  | 'imtp'
  | 'bioimpedance'
  | 'cmj'
  | 'dropJump'
  | 'vo2max'
  | 'profile';

export type ResolvedWeight = {
  weightKg: number;
  source: ImtpWeightSource;
};

export type ImtpResolvedReading = {
  time: number | null;
  date: string;
  peakForceKgf: number | null;
  relativeForce: number | null;
  weightKg: number | null;
  weightSource: ImtpWeightSource | null;
  relativeOrigin: 'measured' | 'calculated' | null;
};

export type ImtpTimelinePoint = {
  time: number;
  date: string;
  peakForceKgf: number | null;
  relativeForce: number | null;
  weightKg: number | null;
  weightSource: ImtpWeightSource | null;
  relativeOrigin: 'measured' | 'calculated' | null;
  count: number;
};

const SOURCE_LABELS: Record<ImtpWeightSource, string> = {
  imtp: 'Peso no teste',
  bioimpedance: 'Peso da Bioimpedância',
  cmj: 'Peso do CMJ',
  dropJump: 'Peso do Drop Jump',
  vo2max: 'Peso do VO₂máx',
  profile: 'Peso do cadastro',
};

export function weightSourceLabel(source: ImtpWeightSource | null | undefined): string {
  return source ? SOURCE_LABELS[source] : '';
}

export function normalizeImtpForceKgf(value: unknown): number | null {
  const numeric = imtpValue(value);
  if (numeric === null) return null;
  return numeric > 1000 ? numeric / 9.80665 : numeric;
}

export function normalizeImtpRelativeForce(value: unknown): number | null {
  const numeric = imtpValue(value);
  if (numeric === null) return null;
  return numeric >= 10 ? numeric / 9.80665 : numeric;
}

type WeightCandidate = {
  time: number | null;
  weightKg: number;
  source: ImtpWeightSource;
  priority: number;
};

function collectWeightCandidates(assessments?: Athlete['assessments']): WeightCandidate[] {
  if (!assessments) return [];
  const buckets: Array<{ list?: Array<{ date?: string; weight?: unknown }>; source: ImtpWeightSource; priority: number }> = [
    { list: assessments.bioimpedance, source: 'bioimpedance', priority: 1 },
    { list: assessments.cmj, source: 'cmj', priority: 2 },
    { list: assessments.dropJump, source: 'dropJump', priority: 3 },
    { list: assessments.vo2max, source: 'vo2max', priority: 4 },
  ];
  const candidates: WeightCandidate[] = [];
  for (const bucket of buckets) {
    for (const item of bucket.list || []) {
      const weightKg = imtpValue(item?.weight);
      if (weightKg === null) continue;
      candidates.push({
        time: metricDay(item?.date || ''),
        weightKg,
        source: bucket.source,
        priority: bucket.priority,
      });
    }
  }
  return candidates;
}

export function resolveBodyMassForImtp(
  testDate: string,
  testWeight: unknown,
  assessments?: Athlete['assessments'],
  athleteWeight?: unknown,
): ResolvedWeight | null {
  const direct = imtpValue(testWeight);
  if (direct !== null) {
    return { weightKg: direct, source: 'imtp' };
  }

  const candidates = collectWeightCandidates(assessments);
  const targetDay = metricDay(testDate);

  if (targetDay !== null) {
    const dated = candidates.filter((c): c is WeightCandidate & { time: number } => c.time !== null);
    if (dated.length > 0) {
      const priorOrSame = dated.filter((c) => c.time <= targetDay);
      const pool = priorOrSame.length > 0 ? priorOrSame : dated;
      const best = [...pool].sort((a, b) => {
        const distA = Math.abs(targetDay - a.time);
        const distB = Math.abs(targetDay - b.time);
        if (distA !== distB) return distA - distB;
        return a.priority - b.priority;
      })[0];
      if (best) return { weightKg: best.weightKg, source: best.source };
    }
  }

  if (candidates.length > 0) {
    const bestUndated = [...candidates].sort((a, b) => a.priority - b.priority)[0];
    if (bestUndated) return { weightKg: bestUndated.weightKg, source: bestUndated.source };
  }

  const profileWeight = imtpValue(athleteWeight);
  if (profileWeight !== null) {
    return { weightKg: profileWeight, source: 'profile' };
  }

  return null;
}

export function resolveImtpEntryMetrics(
  entry: Imtp,
  assessments?: Athlete['assessments'],
  athleteWeight?: unknown,
): ImtpResolvedReading {
  const time = metricDay(entry.date);
  const peakForceKgf = normalizeImtpForceKgf(entry.peakForce);
  const storedRel = normalizeImtpRelativeForce(entry.relativePeakForce);
  const mass = resolveBodyMassForImtp(entry.date, entry.weight, assessments, athleteWeight);

  let relativeForce: number | null = null;
  let relativeOrigin: 'measured' | 'calculated' | null = null;

  if (storedRel !== null) {
    relativeForce = Number(storedRel.toFixed(2));
    relativeOrigin = 'measured';
  } else if (peakForceKgf !== null && mass !== null) {
    relativeForce = Number((peakForceKgf / mass.weightKg).toFixed(2));
    relativeOrigin = mass.source === 'imtp' ? 'measured' : 'calculated';
  }

  return {
    time,
    date: entry.date,
    peakForceKgf: peakForceKgf !== null ? Number(peakForceKgf.toFixed(1)) : null,
    relativeForce,
    weightKg: mass ? Number(mass.weightKg.toFixed(1)) : null,
    weightSource: mass?.source ?? null,
    relativeOrigin,
  };
}

export function imtpEvolutionTimeline(
  assessments?: Athlete['assessments'],
  athleteWeight?: unknown,
): ImtpTimelinePoint[] {
  const rows = assessments?.imtp || [];
  const days = new Map<number, ImtpTimelinePoint>();

  for (const row of rows) {
    const resolved = resolveImtpEntryMetrics(row, assessments, athleteWeight);
    if (resolved.time === null) continue;
    if (resolved.peakForceKgf === null && resolved.relativeForce === null) continue;

    const prev = days.get(resolved.time);
    if (!prev) {
      days.set(resolved.time, {
        time: resolved.time,
        date: resolved.date,
        peakForceKgf: resolved.peakForceKgf,
        relativeForce: resolved.relativeForce,
        weightKg: resolved.weightKg,
        weightSource: resolved.weightSource,
        relativeOrigin: resolved.relativeOrigin,
        count: 1,
      });
      continue;
    }

    const bestPeak =
      resolved.peakForceKgf !== null &&
      (prev.peakForceKgf === null || resolved.peakForceKgf >= prev.peakForceKgf);
    const bestRelOnly =
      prev.peakForceKgf === null &&
      resolved.peakForceKgf === null &&
      resolved.relativeForce !== null &&
      (prev.relativeForce === null || resolved.relativeForce >= prev.relativeForce);

    const winner = bestPeak || bestRelOnly ? resolved : prev;
    days.set(resolved.time, {
      time: resolved.time,
      date: winner.date,
      peakForceKgf: winner.peakForceKgf ?? prev.peakForceKgf ?? resolved.peakForceKgf,
      relativeForce: winner.relativeForce ?? prev.relativeForce ?? resolved.relativeForce,
      weightKg: winner.weightKg ?? prev.weightKg ?? resolved.weightKg,
      weightSource: winner.weightSource ?? prev.weightSource ?? resolved.weightSource,
      relativeOrigin: winner.relativeOrigin ?? prev.relativeOrigin ?? resolved.relativeOrigin,
      count: prev.count + 1,
    });
  }

  return [...days.values()].sort((a, b) => a.time - b.time);
}

export function latestAndPreviousMetric<T extends { time: number }>(
  points: T[],
  pick: (point: T) => number | null,
): { latest: (T & { value: number }) | null; previous: (T & { value: number }) | null } {
  const valid = points
    .map((point) => {
      const value = pick(point);
      return value !== null && Number.isFinite(value) && value > 0 ? { ...point, value } : null;
    })
    .filter((item): item is T & { value: number } => item !== null);

  const latest = valid.length > 0 ? valid[valid.length - 1] : null;
  const previous = valid.length > 1 ? valid[valid.length - 2] : null;
  return { latest, previous };
}
