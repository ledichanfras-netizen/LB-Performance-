import type { WellnessEntry } from '../types';
import {
  calculateSleepHoursFromTimes,
  formatSleepHours,
  getLocalDateString,
  getSafeDateTime,
  safeParseFloat,
} from '../utils';
import {
  normalizeSorenessRegions,
  normalizeSorenessType,
  type SorenessPainType,
} from './wellnessSoreness';

export interface WellnessFormDefaults {
  data: {
    fatigue: number;
    sleep: number;
    sleepHoursFormatted: string;
    calculatedSleepHours: number;
    stress: number;
    soreness: number;
    mood: number;
    cognitiveLoad: number;
    travelFatigue: number;
    sleepQuality: number;
    menstrualPhase: WellnessEntry['menstrualPhase'];
    menstrualSymptoms: string[];
    sleepStartTime: string;
    wakeUpTime: string;
    isMatchDay: boolean;
    emotionalReadiness: number;
    psychologicalReadiness: number;
    psychologyNotes: string;
  };
  date: string;
  sleepStartTime: string;
  wakeUpTime: string;
  isMatchDay: boolean;
  emotionalReadiness: number;
  psychologicalReadiness: number;
  psychologyNotes: string;
  sorenessType: SorenessPainType | undefined;
  sorenessRegions: string[];
  sorenessNotes: string;
  sourceDate?: string;
}

export function getLatestWellnessEntry(wellness?: WellnessEntry[] | null): WellnessEntry | null {
  if (!Array.isArray(wellness) || wellness.length === 0) return null;
  let best: WellnessEntry | null = null;
  let bestTime = -Infinity;
  for (const entry of wellness) {
    if (!entry) continue;
    const ts = getSafeDateTime(entry.date);
    if (!best || ts > bestTime) {
      best = entry;
      bestTime = ts;
    }
  }
  return best;
}

export function buildWellnessFormDefaults(
  sourceEntry?: Partial<WellnessEntry> | null,
  options?: { preserveDate?: boolean; todayDate?: string }
): WellnessFormDefaults {
  const preserveDate = Boolean(options?.preserveDate);
  const todayDate = options?.todayDate || getLocalDateString();
  const sleepStartTime = sourceEntry?.sleepStartTime || '23:00';
  const wakeUpTime = sourceEntry?.wakeUpTime || '07:00';
  const calc = calculateSleepHoursFromTimes(sleepStartTime, wakeUpTime);

  const explicitSleep =
    sourceEntry?.calculatedSleepHours !== undefined && sourceEntry?.calculatedSleepHours !== null
      ? safeParseFloat(sourceEntry.calculatedSleepHours)
      : sourceEntry?.sleep !== undefined && sourceEntry?.sleep !== null
      ? safeParseFloat(sourceEntry.sleep)
      : NaN;

  const sleep =
    sourceEntry?.sleepStartTime && sourceEntry?.wakeUpTime && calc
      ? calc.hours
      : Number.isFinite(explicitSleep)
      ? Math.min(24, Math.max(0, explicitSleep))
      : calc?.hours ?? 8;

  const sleepHoursFormatted =
    sourceEntry?.sleepStartTime && sourceEntry?.wakeUpTime && calc
      ? calc.formatted
      : sourceEntry?.sleepHoursFormatted || formatSleepHours(sleep);

  const soreness = Number(sourceEntry?.soreness ?? 0) || 0;
  const stress = Number(sourceEntry?.stress ?? sourceEntry?.cognitiveLoad ?? 0) || 0;
  const fatigue = Number(sourceEntry?.fatigue ?? 0) || 0;
  const mood = Number(sourceEntry?.mood ?? 0) || 0;
  const sleepQuality = Number(sourceEntry?.sleepQuality ?? 0) || 0;
  const travelFatigue = Number(sourceEntry?.travelFatigue ?? 0) || 0;

  const isMatchDay = preserveDate ? Boolean(sourceEntry?.isMatchDay) : false;
  const emotionalReadiness = Number(sourceEntry?.emotionalReadiness ?? 0) || 0;
  const psychologicalReadiness = Number(sourceEntry?.psychologicalReadiness ?? 0) || 0;
  const psychologyNotes = preserveDate ? String(sourceEntry?.psychologyNotes || '') : '';

  const sorenessType = soreness > 0 ? normalizeSorenessType(sourceEntry?.sorenessType) : undefined;
  const sorenessRegions = soreness > 0 ? normalizeSorenessRegions(sourceEntry?.sorenessRegions) : [];
  const sorenessNotes = soreness > 0 ? String(sourceEntry?.sorenessNotes || '') : '';

  const date = preserveDate && sourceEntry?.date ? String(sourceEntry.date).slice(0, 10) : todayDate;

  return {
    data: {
      fatigue,
      sleep,
      sleepHoursFormatted,
      calculatedSleepHours: sleep,
      stress,
      soreness,
      mood,
      cognitiveLoad: stress,
      travelFatigue,
      sleepQuality,
      menstrualPhase: (sourceEntry?.menstrualPhase || 'Nenhuma') as WellnessEntry['menstrualPhase'],
      menstrualSymptoms: Array.isArray(sourceEntry?.menstrualSymptoms)
        ? [...sourceEntry.menstrualSymptoms]
        : [],
      sleepStartTime,
      wakeUpTime,
      isMatchDay,
      emotionalReadiness,
      psychologicalReadiness,
      psychologyNotes,
    },
    date,
    sleepStartTime,
    wakeUpTime,
    isMatchDay,
    emotionalReadiness,
    psychologicalReadiness,
    psychologyNotes,
    sorenessType,
    sorenessRegions,
    sorenessNotes,
    sourceDate: sourceEntry?.date ? String(sourceEntry.date).slice(0, 10) : undefined,
  };
}
