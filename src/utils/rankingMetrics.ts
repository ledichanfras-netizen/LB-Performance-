import type { Athlete } from '../types';
import { getFatPercentageClassification, getReadinessInsight, safeParseFloat } from '../utils';
import { achievementRows, achievementTotals } from './achievements';
import { normalizeImtpForceKgf, resolveImtpEntryMetrics } from './imtpRelativeStrength';
import { metricDateLabel, metricDay } from './metricTimeline';
import { computeCalibratedLbx, type CalibratedLbxResult } from './performanceInsights';
import { readinessForDisplay } from './readinessDisplay';

export type RankingMetricKey =
  | 'lbx'
  | 'force_rel'
  | 'force_abs'
  | 'cmj'
  | 'abalakov'
  | 'rsi'
  | 'vo2max'
  | 'speed10m'
  | 'speed20m'
  | 'readiness'
  | 'achievements';

export interface RankingMetricOption {
  key: RankingMetricKey;
  label: string;
  shortLabel: string;
  unit: string;
  direction: 'desc' | 'asc';
  description: string;
}

export const RANKING_METRICS: RankingMetricOption[] = [
  {
    key: 'lbx',
    label: 'Índice Geral (LBX)',
    shortLabel: 'Geral LBX',
    unit: 'pts',
    direction: 'desc',
    description: 'Média calibrada por sexo e nível nos pilares avaliados (CMJ, Força relativa e VO₂máx).',
  },
  {
    key: 'force_rel',
    label: 'Força Relativa (IMTP/Iso)',
    shortLabel: 'Força Rel.',
    unit: 'x PC',
    direction: 'desc',
    description: 'Pico de força dividido pelo peso corporal (maior razão indica maior força relativa).',
  },
  {
    key: 'force_abs',
    label: 'Força Máxima (kgf)',
    shortLabel: 'Força Máx.',
    unit: 'kgf',
    direction: 'desc',
    description: 'Maior força isométrica registrada (IMTP ou meio-agachamento isométrico).',
  },
  {
    key: 'cmj',
    label: 'Salto CMJ',
    shortLabel: 'CMJ',
    unit: 'cm',
    direction: 'desc',
    description: 'Altura mais recente registrada no salto com contramovimento (CMJ).',
  },
  {
    key: 'abalakov',
    label: 'Salto Abalakov',
    shortLabel: 'Abalakov',
    unit: 'cm',
    direction: 'desc',
    description: 'Altura mais recente registrada no salto Abalakov (com auxílio dos braços).',
  },
  {
    key: 'rsi',
    label: 'Drop Jump (RSI)',
    shortLabel: 'RSI',
    unit: '',
    direction: 'desc',
    description: 'Índice de força reativa (RSI) mais recente no teste de Drop Jump.',
  },
  {
    key: 'vo2max',
    label: 'VO₂máx',
    shortLabel: 'VO₂máx',
    unit: 'ml/kg/min',
    direction: 'desc',
    description: 'Consumo máximo de oxigênio mais recente avaliado.',
  },
  {
    key: 'speed10m',
    label: 'Velocidade 10m',
    shortLabel: '10m',
    unit: 's',
    direction: 'asc',
    description: 'Menor tempo no sprint de 10 metros (mais rápido lidera).',
  },
  {
    key: 'speed20m',
    label: 'Velocidade 20m',
    shortLabel: '20m',
    unit: 's',
    direction: 'asc',
    description: 'Menor tempo no sprint de 20 metros (mais rápido lidera).',
  },
  {
    key: 'readiness',
    label: 'Prontidão Recente',
    shortLabel: 'Prontidão',
    unit: '%',
    direction: 'desc',
    description: 'Pontuação mais recente de bem-estar e prontidão registrada pelo atleta.',
  },
  {
    key: 'achievements',
    label: 'Conquistas Confirmadas',
    shortLabel: 'Conquistas',
    unit: '',
    direction: 'desc',
    description: 'Títulos, pódios, medalhas e marcas confirmadas pelo treinador.',
  },
];

export type MetricReadingDetail = {
  value: number;
  date: string;
  dateLabel: string;
  source?: string;
  classification?: string;
  delta?: number | null;
};

export interface AthleteRankingEntry {
  id: string;
  athlete_name: string;
  photoUrl?: string;
  modality: string;
  competitiveLevel: string;
  position: string;
  gender: 'M' | 'F';
  age: number | null;
  forca: number; // kept for backward compatibility
  lbx: CalibratedLbxResult;
  forceAbs: MetricReadingDetail | null;
  forceRel: MetricReadingDetail | null;
  cmj: MetricReadingDetail | null;
  abalakov: MetricReadingDetail | null;
  rsi: MetricReadingDetail | null;
  vo2max: MetricReadingDetail | null;
  vam: number | null;
  speed10m: MetricReadingDetail | null;
  speed20m: MetricReadingDetail | null;
  readiness: MetricReadingDetail | null;
  bodyFat: MetricReadingDetail | null;
  achievements: {
    total: number;
    titles: number;
    podiums: number;
    gold: number;
    silver: number;
    bronze: number;
  };
  workouts30d: number;
  lastUpdatedLabel: string | null;
  assessedPillars: number;
}

function calcAge(dob?: string): number | null {
  const day = metricDay(dob || '');
  if (day === null) return null;
  const birth = new Date(day);
  const now = new Date();
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  const m = now.getUTCMonth() - birth.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < birth.getUTCDate())) age -= 1;
  return age >= 5 && age <= 110 ? age : null;
}

function positiveNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : safeParseFloat(String(v));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function formatDay(date?: string): string {
  const day = metricDay(date || '');
  return day !== null ? metricDateLabel(day, true) : '';
}

function sortByDateDesc<T extends { date?: string; id?: string }>(items?: T[]): T[] {
  return [...(items || [])]
    .filter((item) => item && metricDay(item.date || '') !== null)
    .sort((a, b) => {
      const diff = (metricDay(b.date || '') ?? 0) - (metricDay(a.date || '') ?? 0);
      return diff !== 0 ? diff : String(b.id || '').localeCompare(String(a.id || ''));
    });
}

function classifyCmj(height: number, gender: 'M' | 'F'): string {
  if (gender === 'F') {
    if (height >= 44) return 'Elite';
    if (height >= 36) return 'Excelente';
    if (height >= 28) return 'Competitivo';
    return 'Em evolução';
  }
  if (height >= 55) return 'Elite';
  if (height >= 46) return 'Excelente';
  if (height >= 38) return 'Competitivo';
  return 'Em evolução';
}

function classifyVo2(vo2: number, gender: 'M' | 'F'): string {
  if (gender === 'F') {
    if (vo2 >= 56) return 'Elite';
    if (vo2 >= 48) return 'Excelente';
    if (vo2 >= 40) return 'Competitivo';
    return 'Em evolução';
  }
  if (vo2 >= 62) return 'Elite';
  if (vo2 >= 54) return 'Excelente';
  if (vo2 >= 46) return 'Competitivo';
  return 'Em evolução';
}

function classifyForceRel(rel: number, gender: 'M' | 'F'): string {
  if (gender === 'F') {
    if (rel >= 2.5) return 'Elite';
    if (rel >= 2.1) return 'Excelente';
    if (rel >= 1.7) return 'Competitivo';
    return 'Em evolução';
  }
  if (rel >= 3.0) return 'Elite';
  if (rel >= 2.5) return 'Excelente';
  if (rel >= 2.0) return 'Competitivo';
  return 'Em evolução';
}

function classifyRsi(rsi: number): string {
  if (rsi >= 2.5) return 'Elite';
  if (rsi >= 2.0) return 'Excelente';
  if (rsi >= 1.5) return 'Bom';
  return 'Em evolução';
}

function classifySprint10(time: number): string {
  if (time <= 1.75) return 'Elite';
  if (time <= 1.9) return 'Excelente';
  if (time <= 2.1) return 'Competitivo';
  return 'Em evolução';
}

function classifySprint20(time: number): string {
  if (time <= 2.95) return 'Elite';
  if (time <= 3.2) return 'Excelente';
  if (time <= 3.5) return 'Competitivo';
  return 'Em evolução';
}

function latestReadingWithDelta<T extends { date?: string; id?: string }>(
  list: T[],
  extractor: (item: T) => number | null,
  classifier?: (value: number) => string,
  source?: string,
): MetricReadingDetail | null {
  const valid = list
    .map((item) => ({ item, value: extractor(item) }))
    .filter((entry): entry is { item: T; value: number } => entry.value !== null);
  if (!valid.length) return null;
  const latest = valid[0];
  const prev = valid[1];
  return {
    value: latest.value,
    date: latest.item.date || '',
    dateLabel: formatDay(latest.item.date),
    source,
    classification: classifier ? classifier(latest.value) : undefined,
    delta: prev ? Number((latest.value - prev.value).toFixed(2)) : null,
  };
}

export function buildAthleteRanking(athletes: Athlete[], referenceNow = new Date()): AthleteRankingEntry[] {
  const cutoffMs = referenceNow.getTime() - 30 * 24 * 60 * 60 * 1000;

  return athletes
    .filter((a) => a && a.id && a.name)
    .map((athlete) => {
      const gender: 'M' | 'F' = athlete.gender === 'F' ? 'F' : 'M';
      const age = calcAge(athlete.dob);
      const lbx = computeCalibratedLbx(athlete);

      // Force (prefer IMTP, fallback to isometric half squat)
      const imtpSorted = sortByDateDesc(athlete.assessments?.imtp);
      const isoSorted = sortByDateDesc(athlete.assessments?.isometricStrength);

      let forceAbs: MetricReadingDetail | null = null;
      let forceRel: MetricReadingDetail | null = null;

      if (imtpSorted.length > 0) {
        const imtpResolved = imtpSorted.map((entry) =>
          resolveImtpEntryMetrics(entry, athlete.assessments, athlete.weight),
        );
        const absValid = imtpResolved.filter((r) => r.peakForceKgf !== null && r.peakForceKgf > 0);
        if (absValid.length > 0) {
          const cur = Number(absValid[0].peakForceKgf!.toFixed(1));
          const prev = absValid[1]?.peakForceKgf;
          forceAbs = {
            value: cur,
            date: absValid[0].date,
            dateLabel: formatDay(absValid[0].date),
            source: 'IMTP',
            delta: prev ? Number((cur - prev).toFixed(1)) : null,
          };
        }
        const relValid = imtpResolved.filter((r) => r.relativeForce !== null && r.relativeForce > 0);
        if (relValid.length > 0) {
          const cur = Number(relValid[0].relativeForce!.toFixed(2));
          const prev = relValid[1]?.relativeForce;
          forceRel = {
            value: cur,
            date: relValid[0].date,
            dateLabel: formatDay(relValid[0].date),
            source: 'IMTP',
            classification: classifyForceRel(cur, gender),
            delta: prev ? Number((cur - prev).toFixed(2)) : null,
          };
        }
      }

      if (!forceAbs && isoSorted.length > 0) {
        forceAbs = latestReadingWithDelta(
          isoSorted,
          (s) => {
            const raw = normalizeImtpForceKgf(s.halfSquatKgf);
            return raw && raw > 0 ? Number(raw.toFixed(1)) : null;
          },
          undefined,
          'Isométrica',
        );
      }

      const bioSorted = sortByDateDesc(athlete.assessments?.bioimpedance);
      const fallbackWeight = positiveNum(bioSorted[0]?.weight) ?? positiveNum(athlete.weight);
      if (!forceRel && forceAbs && fallbackWeight) {
        const rel = Number((forceAbs.value / fallbackWeight).toFixed(2));
        forceRel = {
          value: rel,
          date: forceAbs.date,
          dateLabel: forceAbs.dateLabel,
          source: forceAbs.source,
          classification: classifyForceRel(rel, gender),
          delta: null,
        };
      }

      const cmjSorted = sortByDateDesc(athlete.assessments?.cmj);
      const cmj = latestReadingWithDelta(
        cmjSorted,
        (c) => {
          const h = positiveNum(c.height);
          return h !== null ? Number(h.toFixed(1)) : null;
        },
        (v) => classifyCmj(v, gender),
        'CMJ',
      );

      const abalakovSorted = sortByDateDesc(athlete.assessments?.abalakov);
      const abalakov = latestReadingWithDelta(
        abalakovSorted,
        (c) => {
          const h = positiveNum(c.height);
          return h !== null ? Number(h.toFixed(1)) : null;
        },
        (v) => classifyCmj(v, gender),
        'Abalakov',
      );

      const djSorted = sortByDateDesc(athlete.assessments?.dropJump);
      const rsi = latestReadingWithDelta(
        djSorted,
        (d) => {
          const v = positiveNum(d.rsi);
          return v !== null ? Number(v.toFixed(2)) : null;
        },
        classifyRsi,
        'Drop Jump',
      );

      const vo2Sorted = sortByDateDesc(athlete.assessments?.vo2max);
      const vo2max = latestReadingWithDelta(
        vo2Sorted,
        (v) => {
          const val = positiveNum(v.vo2max);
          return val !== null ? Number(val.toFixed(1)) : null;
        },
        (v) => classifyVo2(v, gender),
        'VO₂máx',
      );
      const vam = positiveNum(vo2Sorted[0]?.vam);

      const speedSorted = sortByDateDesc(athlete.assessments?.speed);
      const speed10m = latestReadingWithDelta(
        speedSorted,
        (s) => {
          const t = positiveNum(s.time10m);
          return t !== null ? Number(t.toFixed(2)) : null;
        },
        classifySprint10,
        'Sprint 10m',
      );
      const speed20m = latestReadingWithDelta(
        speedSorted,
        (s) => {
          const t = positiveNum(s.time20m);
          return t !== null ? Number(t.toFixed(2)) : null;
        },
        classifySprint20,
        'Sprint 20m',
      );

      const wellnessSorted = sortByDateDesc(athlete.wellness);
      const readinessNormalized = wellnessSorted
        .map((w) => ({ w, n: readinessForDisplay(w) }))
        .filter((x) => typeof x.n.readinessScore === 'number' && Number.isFinite(x.n.readinessScore) && x.n.readinessScore! > 0);
      const readiness: MetricReadingDetail | null = readinessNormalized.length
        ? {
            value: Math.round(readinessNormalized[0].n.readinessScore!),
            date: readinessNormalized[0].w.date,
            dateLabel: formatDay(readinessNormalized[0].w.date),
            classification: getReadinessInsight(readinessNormalized[0].n.readinessScore!).text,
            delta: readinessNormalized[1]
              ? Math.round(readinessNormalized[0].n.readinessScore! - readinessNormalized[1].n.readinessScore!)
              : null,
          }
        : null;

      const bodyFatVal = positiveNum(bioSorted[0]?.fatPercentage);
      const bodyFat: MetricReadingDetail | null =
        bodyFatVal !== null
          ? {
              value: Number(bodyFatVal.toFixed(1)),
              date: bioSorted[0].date,
              dateLabel: formatDay(bioSorted[0].date),
              classification: getFatPercentageClassification(bodyFatVal, age ?? 25, gender).label,
              delta: positiveNum(bioSorted[1]?.fatPercentage) !== null
                ? Number((bodyFatVal - positiveNum(bioSorted[1]?.fatPercentage)!).toFixed(1))
                : null,
            }
          : null;

      const athAchRows = achievementRows([athlete]);
      const achTotals = achievementTotals(athAchRows);

      const workouts30d = (athlete.workouts || []).filter((w) => {
        const d = metricDay(w.date || '');
        return d !== null && d >= cutoffMs;
      }).length;

      const allDates = [
        forceAbs?.date,
        cmj?.date,
        abalakov?.date,
        rsi?.date,
        vo2max?.date,
        speed10m?.date,
        speed20m?.date,
        readiness?.date,
        bodyFat?.date,
      ]
        .map((d) => metricDay(d || ''))
        .filter((d): d is number => d !== null);

      const latestTimestamp = allDates.length ? Math.max(...allDates) : null;

      const assessedPillars = [forceAbs, cmj, abalakov, rsi, vo2max, speed10m || speed20m, readiness, bodyFat].filter(Boolean).length;

      return {
        id: athlete.id,
        athlete_name: athlete.name,
        photoUrl: athlete.photoUrl,
        modality: (athlete.modality || '').trim() || 'Não informada',
        competitiveLevel: (athlete.competitiveLevel || '').trim() || 'Não informado',
        position: (athlete.position || '').trim(),
        gender,
        age,
        forca: forceAbs?.value ?? 0,
        lbx,
        forceAbs,
        forceRel,
        cmj,
        abalakov,
        rsi,
        vo2max,
        vam: vam !== null ? Number(vam.toFixed(1)) : null,
        speed10m,
        speed20m,
        readiness,
        bodyFat,
        achievements: {
          total: achTotals.total,
          titles: achTotals.titles,
          podiums: achTotals.podiums,
          gold: achTotals.gold,
          silver: achTotals.silver,
          bronze: achTotals.bronze,
        },
        workouts30d,
        lastUpdatedLabel: latestTimestamp !== null ? metricDateLabel(latestTimestamp, true) : null,
        assessedPillars,
      };
    });
}

export function getMetricValue(entry: AthleteRankingEntry, metric: RankingMetricKey): number | null {
  switch (metric) {
    case 'lbx':
      return entry.lbx.score > 0 ? entry.lbx.score : null;
    case 'force_rel':
      return entry.forceRel?.value ?? null;
    case 'force_abs':
      return entry.forceAbs?.value ?? null;
    case 'cmj':
      return entry.cmj?.value ?? null;
    case 'abalakov':
      return entry.abalakov?.value ?? null;
    case 'rsi':
      return entry.rsi?.value ?? null;
    case 'vo2max':
      return entry.vo2max?.value ?? null;
    case 'speed10m':
      return entry.speed10m?.value ?? null;
    case 'speed20m':
      return entry.speed20m?.value ?? null;
    case 'readiness':
      return entry.readiness?.value ?? null;
    case 'achievements':
      return entry.achievements.total > 0 ? entry.achievements.total : null;
  }
}

export function getMetricClassification(entry: AthleteRankingEntry, metric: RankingMetricKey): string {
  switch (metric) {
    case 'lbx':
      return entry.lbx.tierLabel;
    case 'force_rel':
      return entry.forceRel?.classification || 'Sem avaliação';
    case 'force_abs':
      return entry.forceAbs?.source || 'Sem avaliação';
    case 'cmj':
      return entry.cmj?.classification || 'Sem avaliação';
    case 'abalakov':
      return entry.abalakov?.classification || 'Sem avaliação';
    case 'rsi':
      return entry.rsi?.classification || 'Sem avaliação';
    case 'vo2max':
      return entry.vo2max?.classification || 'Sem avaliação';
    case 'speed10m':
      return entry.speed10m?.classification || 'Sem avaliação';
    case 'speed20m':
      return entry.speed20m?.classification || 'Sem avaliação';
    case 'readiness':
      return entry.readiness?.classification || 'Sem registro';
    case 'achievements': {
      if (entry.achievements.total === 0) return 'Sem conquistas confirmadas';
      const parts: string[] = [];
      if (entry.achievements.titles > 0) parts.push(`${entry.achievements.titles} título(s)`);
      if (entry.achievements.podiums > 0) parts.push(`${entry.achievements.podiums} pódio(s)`);
      return parts.join(' · ') || 'Confirmadas';
    }
  }
}

export function getMetricDateLabel(entry: AthleteRankingEntry, metric: RankingMetricKey): string | null {
  switch (metric) {
    case 'lbx':
      return entry.lastUpdatedLabel;
    case 'force_rel':
      return entry.forceRel?.dateLabel || null;
    case 'force_abs':
      return entry.forceAbs?.dateLabel || null;
    case 'cmj':
      return entry.cmj?.dateLabel || null;
    case 'abalakov':
      return entry.abalakov?.dateLabel || null;
    case 'rsi':
      return entry.rsi?.dateLabel || null;
    case 'vo2max':
      return entry.vo2max?.dateLabel || null;
    case 'speed10m':
      return entry.speed10m?.dateLabel || null;
    case 'speed20m':
      return entry.speed20m?.dateLabel || null;
    case 'readiness':
      return entry.readiness?.dateLabel || null;
    case 'achievements':
      return entry.achievements.total > 0
        ? `${entry.achievements.gold} ouro · ${entry.achievements.silver} prata · ${entry.achievements.bronze} bronze`
        : null;
  }
}

export function formatMetricValue(value: number | null, metric: RankingMetricKey): string {
  if (value === null || !Number.isFinite(value)) return '—';
  switch (metric) {
    case 'lbx':
    case 'readiness':
    case 'achievements':
      return String(Math.round(value));
    case 'force_rel':
    case 'rsi':
    case 'speed10m':
    case 'speed20m':
      return value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case 'force_abs':
    case 'cmj':
    case 'abalakov':
    case 'vo2max':
      return value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }
}

export function sortRankingEntries(entries: AthleteRankingEntry[], metric: RankingMetricKey): {
  ranked: AthleteRankingEntry[];
  unranked: AthleteRankingEntry[];
} {
  const option = RANKING_METRICS.find((m) => m.key === metric) ?? RANKING_METRICS[0];
  const ranked: AthleteRankingEntry[] = [];
  const unranked: AthleteRankingEntry[] = [];

  for (const entry of entries) {
    const val = getMetricValue(entry, metric);
    if (val === null) unranked.push(entry);
    else ranked.push(entry);
  }

  ranked.sort((a, b) => {
    const va = getMetricValue(a, metric)!;
    const vb = getMetricValue(b, metric)!;
    const primary = option.direction === 'asc' ? va - vb : vb - va;
    if (primary !== 0) return primary;
    if (metric === 'achievements') {
      if (b.achievements.titles !== a.achievements.titles) return b.achievements.titles - a.achievements.titles;
      if (b.achievements.podiums !== a.achievements.podiums) return b.achievements.podiums - a.achievements.podiums;
      if (b.achievements.gold !== a.achievements.gold) return b.achievements.gold - a.achievements.gold;
    }
    if (b.lbx.score !== a.lbx.score) return b.lbx.score - a.lbx.score;
    return a.athlete_name.localeCompare(b.athlete_name, 'pt-BR');
  });

  unranked.sort((a, b) => a.athlete_name.localeCompare(b.athlete_name, 'pt-BR'));

  return { ranked, unranked };
}
