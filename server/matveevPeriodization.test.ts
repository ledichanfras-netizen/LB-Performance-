import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMatveevModel,
  suggestMatveevPhases,
} from '../src/utils/matveevPeriodization';
import type { Athlete } from '../src/types';

const baseAthlete: Pick<
  Athlete,
  'workouts' | 'externalSessions' | 'matches' | 'periodizationStart' | 'periodizationEnd' | 'matveevPlan'
> = {
  periodizationStart: '2026-11-02',
  periodizationEnd: '2027-01-17',
  workouts: [
    // Week S1 (2026-11-02 .. 2026-11-08)
    {
      id: 'w1',
      date: '2026-11-03',
      name: 'Rodagem base',
      phase: 'Base',
      status: 'completed',
      exercises: [],
      durationMinutes: 60,
      rpe: 4,
    },
    {
      id: 'w2',
      date: '2026-11-05',
      name: 'Força',
      phase: 'Base',
      status: 'completed',
      exercises: [],
      durationMinutes: 50,
      rpe: 0, // Valid zero PSE
    },
    // Pending workout must NOT enter realized minutes/load
    {
      id: 'w3',
      date: '2026-11-07',
      name: 'Longo planejado',
      phase: 'Base',
      status: 'planned',
      exercises: [],
      durationMinutes: 90,
      rpe: 5,
    },
    // Incomplete workout (missing duration & PSE) must be tracked without estimating
    {
      id: 'w4',
      date: '2026-11-10',
      name: 'Mobilidade',
      phase: 'Base',
      status: 'completed',
      exercises: [],
    },
    // Missed workout must NOT inflate volume
    {
      id: 'w5',
      date: '2026-11-11',
      name: 'Tiro',
      phase: 'Base',
      status: 'missed',
      exercises: [],
      durationMinutes: 45,
      rpe: 8,
    },
  ],
  externalSessions: [
    {
      id: 'e1',
      date: '2026-11-06',
      type: 'tecnico',
      durationMinutes: 40,
      rpe: 6,
      load: 240,
    },
  ],
  matches: [
    {
      id: 'm1',
      athleteId: 'ath-1',
      title: '10 km Principal',
      sport: 'Corrida / Atletismo',
      type: 'Prova / Corrida',
      date: '2027-01-17',
      venueType: 'Fora',
      priority: 'A',
      status: 'Agendado',
    },
    {
      id: 'm2',
      athleteId: 'ath-1',
      title: 'Prova Cancelada',
      sport: 'Corrida / Atletismo',
      type: 'Prova / Corrida',
      date: '2026-12-06',
      venueType: 'Fora',
      priority: 'A',
      status: 'Cancelado',
    },
  ],
};

test('suggestMatveevPhases generates 4 ordered stages ending with 1-week transition after primary race', () => {
  const { phases, targetRace } = suggestMatveevPhases({
    todayIso: '2026-11-12',
    periodizationStart: baseAthlete.periodizationStart,
    periodizationEnd: baseAthlete.periodizationEnd,
    workouts: baseAthlete.workouts,
    externalSessions: baseAthlete.externalSessions,
    matches: baseAthlete.matches,
  });

  assert.equal(phases.length, 4);
  assert.deepEqual(
    phases.map((p) => p.key),
    ['general', 'specific', 'competitive', 'transition']
  );
  assert.equal(targetRace?.title, '10 km Principal');
  assert.equal(phases[2].endDate, '2027-01-17');
  assert.equal(phases[3].startDate, '2027-01-18');
  assert.equal(phases[3].endDate, '2027-01-24');
});

test('buildMatveevModel aggregates only completed/external sessions, preserves PSE=0, ignores planned/missed, and marks primary race', () => {
  const model = buildMatveevModel(baseAthlete, {
    todayIso: '2026-11-12',
    range: 'cycle',
  });

  assert.equal(model.isSuggested, true);
  assert.equal(model.weeks[0].startDate, '2026-11-02');
  // S1: 60 (w1) + 50 (w2) + 40 (e1) = 150 min (w3 planned excluded)
  assert.equal(model.weeks[0].totalMinutes, 150);
  // S1 load: 60*4 + 50*0 + 40*6 = 480 UA
  assert.equal(model.weeks[0].totalLoad, 480);
  // S1 avgRpe: (4 + 0 + 6) / 3 = 3.3
  assert.equal(model.weeks[0].avgRpe, 3.3);
  assert.equal(model.weeks[0].completedCount, 2);
  assert.equal(model.weeks[0].externalCount, 1);
  assert.equal(model.weeks[0].pendingCount, 1);

  // S2: w4 has missing duration & PSE, w5 missed excluded
  assert.equal(model.weeks[1].totalMinutes, 0);
  assert.equal(model.weeks[1].totalLoad, 0);
  assert.equal(model.weeks[1].missingDurationCount, 1);
  assert.equal(model.weeks[1].missingPseCount, 1);
  assert.equal(model.weeks[1].missedCount, 1);

  // Cancelled race ignored, active Priority A marked
  const cancelledWeek = model.weeks.find((w) => w.startDate <= '2026-12-06' && w.endDate >= '2026-12-06');
  assert.equal(cancelledWeek?.matches.length, 0);

  const raceWeek = model.weeks.find((w) => w.hasPrimaryRace);
  assert.ok(raceWeek);
  assert.equal(raceWeek.matches[0].title, '10 km Principal');
});

test('buildMatveevModel uses saved custom phases when valid and marks isSuggested as false', () => {
  const model = buildMatveevModel(
    {
      ...baseAthlete,
      matveevPlan: {
        phases: [
          {
            key: 'general',
            label: 'Preparatório Geral',
            startDate: '2026-11-02',
            endDate: '2026-11-29',
            focus: 'Volume progressivo',
          },
          {
            key: 'specific',
            label: 'Preparatório Específico',
            startDate: '2026-11-30',
            endDate: '2026-12-27',
            focus: 'Ritmo de 10 km',
          },
          {
            key: 'competitive',
            label: 'Competitivo / Peak',
            startDate: '2026-12-28',
            endDate: '2027-01-17',
            focus: 'Polimento final',
          },
          {
            key: 'transition',
            label: 'Transição',
            startDate: '2027-01-18',
            endDate: '2027-01-24',
            focus: 'Soltura leve',
          },
        ],
      },
    },
    { todayIso: '2026-11-12', range: 'cycle' }
  );

  assert.equal(model.isSuggested, false);
  assert.equal(model.phaseSummaries[0].focus, 'Volume progressivo');
  assert.equal(model.phaseSummaries[0].totalMinutes, 150);
  assert.equal(model.phaseSummaries[0].totalLoad, 480);
});
