import assert from 'node:assert/strict';
import test from 'node:test';
import type { WellnessEntry } from '../src/types';
import { buildWellnessFormDefaults, getLatestWellnessEntry } from '../src/utils/wellnessDefaults';

test('getLatestWellnessEntry selects the most recent readiness record regardless of input order', () => {
  const entries = [
    { id: 'w1', date: '2026-12-01', fatigue: 4 },
    { id: 'w3', date: '2026-12-08', fatigue: 2 },
    { id: 'w2', date: '2026-12-05', fatigue: 3 },
  ] as WellnessEntry[];

  const latest = getLatestWellnessEntry(entries);
  assert.equal(latest?.id, 'w3');
  assert.equal(getLatestWellnessEntry([]), null);
});

test('buildWellnessFormDefaults pre-fills sleep schedule and all readiness metrics from latest check-in using today date', () => {
  const lastEntry: Partial<WellnessEntry> = {
    id: 'w-prev',
    date: '2026-12-08',
    sleepStartTime: '22:30',
    wakeUpTime: '06:30',
    sleep: 8,
    sleepQuality: 9,
    fatigue: 2,
    stress: 3,
    cognitiveLoad: 3,
    soreness: 4,
    mood: 8,
    sorenessType: 'doms',
    sorenessRegions: ['posterior_coxa'],
    sorenessNotes: 'Leve rigidez',
    menstrualPhase: 'Folicular',
    menstrualSymptoms: ['Inchaço'],
    isMatchDay: true,
    emotionalReadiness: 9,
    psychologicalReadiness: 8,
    psychologyNotes: 'Parecer antigo',
  };

  const defaults = buildWellnessFormDefaults(lastEntry, { todayDate: '2026-12-09' });
  assert.equal(defaults.date, '2026-12-09');
  assert.equal(defaults.sourceDate, '2026-12-08');
  assert.equal(defaults.sleepStartTime, '22:30');
  assert.equal(defaults.wakeUpTime, '06:30');
  assert.equal(defaults.data.sleep, 8);
  assert.equal(defaults.data.sleepHoursFormatted, '8h');
  assert.equal(defaults.data.sleepQuality, 9);
  assert.equal(defaults.data.fatigue, 2);
  assert.equal(defaults.data.stress, 3);
  assert.equal(defaults.data.soreness, 4);
  assert.equal(defaults.data.mood, 8);
  assert.equal(defaults.sorenessType, 'doms');
  assert.deepEqual(defaults.sorenessRegions, ['posterior_coxa']);
  assert.equal(defaults.sorenessNotes, 'Leve rigidez');
  assert.equal(defaults.data.menstrualPhase, 'Folicular');
  assert.deepEqual(defaults.data.menstrualSymptoms, ['Inchaço']);
  // Match day flag shouldn't automatically trigger on a non-match day
  assert.equal(defaults.isMatchDay, false);
  assert.equal(defaults.psychologyNotes, '');
});

test('buildWellnessFormDefaults resets cleanly when no previous entry exists', () => {
  const defaults = buildWellnessFormDefaults(null, { todayDate: '2026-12-09' });
  assert.equal(defaults.date, '2026-12-09');
  assert.equal(defaults.sleepStartTime, '23:00');
  assert.equal(defaults.wakeUpTime, '07:00');
  assert.equal(defaults.data.sleep, 8);
  assert.equal(defaults.data.fatigue, 0);
  assert.equal(defaults.data.sleepQuality, 0);
  assert.equal(defaults.data.stress, 0);
  assert.equal(defaults.data.soreness, 0);
  assert.equal(defaults.data.mood, 0);
  assert.equal(defaults.sourceDate, undefined);
});
