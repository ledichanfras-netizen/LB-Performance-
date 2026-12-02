import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Athlete } from '../src/types';
import {
  buildExecutiveSummaryData,
  buildTriageReminderMessage,
  computeAdherenceAndLoadTrend,
  computeAthleteOnboardingChecklist,
  computeCalibratedLbx,
  computeCoachRosterTriage,
  computeGoalProgress,
  computePersonalRecords,
  computePostWorkoutFeedback,
  computeSymmetryAndBodySummary,
} from '../src/utils/performanceInsights';
import AthleteDashboardPanel from '../src/components/AthleteDashboardPanel';
import MetricEvolution from '../src/components/MetricEvolution';
import PostWorkoutFeedbackModal from '../src/components/PostWorkoutFeedbackModal';

const makeAthlete = (patch: Partial<Athlete> = {}): Athlete => ({
  id: 'ath-test',
  name: 'Mariana Costa',
  dob: '2000-06-15',
  gender: 'F',
  weight: 60,
  height: 168,
  modality: 'Futebol',
  competitiveLevel: 'profissional',
  assessments: {},
  wellness: [],
  workouts: [],
  externalSessions: [],
  ...patch,
});

test('computeCalibratedLbx calibrates targets by gender and competitive tier and computes fair baseline delta', () => {
  const femalePro = makeAthlete({
    gender: 'F',
    competitiveLevel: 'profissional',
    weight: 60,
    assessments: {
      cmj: [
        { id: 'c1', date: '2026-10-01', height: 34 },
        { id: 'c2', date: '2026-12-01', height: 41 },
      ],
      imtp: [
        { id: 'i1', date: '2026-10-01', peakForce: 120, relativePeakForce: 2.0 },
        { id: 'i2', date: '2026-12-01', peakForce: 141, relativePeakForce: 2.35 },
      ],
      vo2max: [
        { id: 'v1', date: '2026-12-01', vo2max: 54 },
      ],
    },
  });

  const lbxFemale = computeCalibratedLbx(femalePro);
  assert.equal(lbxFemale.categoryLabel, 'Feminino · Competitivo / Pro');
  assert.equal(lbxFemale.pillarsCount, 3);
  assert.equal(lbxFemale.force?.targetRelative, 2.35);
  assert.equal(lbxFemale.force?.score, 100);
  assert.equal(lbxFemale.vo2max?.score, 100);
  assert.ok(lbxFemale.score >= 95);
  // Baseline delta only uses matching multi-point pillars (CMJ + IMTP), so adding 1st VO2 test does not skew delta negative or artificially high
  assert.ok(lbxFemale.baselineDelta !== null && lbxFemale.baselineDelta > 10);

  const maleEliteSameValues = computeCalibratedLbx({
    ...femalePro,
    gender: 'M',
    competitiveLevel: 'elite',
  });
  assert.equal(maleEliteSameValues.categoryLabel, 'Masculino · Alto Rendimento');
  assert.ok(maleEliteSameValues.score < lbxFemale.score);
});

test('computeSymmetryAndBodySummary keeps bilateral D/E isometric force separate and computes bioimpedance deltas', () => {
  const athlete = makeAthlete({
    assessments: {
      isometricStrength: [
        {
          id: 'iso-1',
          date: '2026-12-01',
          quadricepsR: 60,
          quadricepsL: 50,
          hamstringsR: 36,
          hamstringsL: 24,
        },
      ],
      bioimpedance: [
        { id: 'b1', date: '2026-10-01', weight: 62, fatPercentage: 19.5, muscleMass: 27.0 },
        { id: 'b2', date: '2026-12-01', weight: 60.5, fatPercentage: 17.2, muscleMass: 28.4 },
      ],
    },
  });

  const summary = computeSymmetryAndBodySummary(athlete);
  assert.ok(summary.isometric);
  assert.equal(summary.isometric!.quadR, 60);
  assert.equal(summary.isometric!.quadL, 50);
  assert.equal(summary.isometric!.hamR, 36);
  assert.equal(summary.isometric!.hamL, 24);
  assert.ok(summary.isometric!.quadAsymmetry.value > 15);
  assert.equal(summary.isometric!.overallStatus, 'Desequilíbrio');

  assert.ok(summary.bioimpedance);
  assert.equal(summary.bioimpedance!.fatPercentage, 17.2);
  assert.equal(summary.bioimpedance!.muscleMass, 28.4);
  assert.equal(summary.bioimpedance!.fatDelta, -2.3);
  assert.equal(summary.bioimpedance!.muscleDelta, 1.4);
});

test('computeAdherenceAndLoadTrend calculates 28d adherence, active streak, 4w load delta and retention risk', () => {
  const activeAthlete = makeAthlete({
    wellness: [
      { id: 'w1', date: '2026-12-01', readinessScore: 84, fatigue: 2, sleep: 8, stress: 2, soreness: 1, mood: 8 },
      { id: 'w2', date: '2026-11-30', readinessScore: 80, fatigue: 3, sleep: 7.5, stress: 2, soreness: 2, mood: 8 },
      { id: 'w3', date: '2026-11-29', readinessScore: 78, fatigue: 3, sleep: 7.5, stress: 3, soreness: 2, mood: 7 },
    ] as any,
    workouts: [
      { id: 'wk1', date: '2026-12-01', status: 'completed', rpe: 6, durationMinutes: 60 }, // 360 UA (current week)
      { id: 'wk2', date: '2026-11-25', status: 'completed', rpe: 5, durationMinutes: 60 }, // 300 UA (prior week 1)
      { id: 'wk3', date: '2026-11-18', status: 'completed', rpe: 5, durationMinutes: 60 }, // 300 UA (prior week 2)
      { id: 'wk4', date: '2026-11-10', status: 'missed' },
    ] as any,
  });

  const trend = computeAdherenceAndLoadTrend(activeAthlete, '2026-12-01');
  assert.equal(trend.completed28d, 3);
  assert.equal(trend.eligible28d, 4);
  assert.equal(trend.adherencePct, 75);
  assert.equal(trend.activeStreakDays, 3);
  assert.equal(trend.daysSinceLastActivity, 0);
  assert.equal(trend.avg4WeekLoad, 300);
  assert.equal(trend.weeklyLoadDeltaPct, 20);
  assert.equal(trend.isRetentionRisk, false);

  const inactiveAthlete = makeAthlete({
    wellness: [{ id: 'w-old', date: '2026-11-20', readinessScore: 75 } as any],
    workouts: [{ id: 'wk-old', date: '2026-11-20', status: 'completed' } as any],
  });
  const risk = computeAdherenceAndLoadTrend(inactiveAthlete, '2026-12-01');
  assert.equal(risk.daysSinceLastActivity, 11);
  assert.equal(risk.isRetentionRisk, true);
});

test('computePersonalRecords and buildExecutiveSummaryData aggregate PRs and 90-day deltas', () => {
  const athlete = makeAthlete({
    weight: 60,
    assessments: {
      cmj: [
        { id: 'c1', date: '2026-09-10', height: 35 },
        { id: 'c2', date: '2026-12-01', height: 42.5 },
      ],
      imtp: [
        { id: 'i1', date: '2026-09-10', peakForce: 130, relativePeakForce: 2.17 },
        { id: 'i2', date: '2026-12-01', peakForce: 156, relativePeakForce: 2.6 },
      ],
      dropJump: [
        { id: 'd1', date: '2026-09-10', rsi: 1.65 },
        { id: 'd2', date: '2026-12-01', rsi: 2.12 },
      ],
    },
    wellness: [
      { id: 'w1', date: '2026-12-01', readinessScore: 86, fatigue: 2, sleep: 8, stress: 2, soreness: 1, mood: 8 },
    ] as any,
    workouts: [
      { id: 'wk1', date: '2026-12-01', status: 'completed', rpe: 6, durationMinutes: 50 },
      { id: 'wk2', date: '2026-11-28', status: 'planned' },
    ] as any,
  });

  const prs = computePersonalRecords(athlete);
  assert.equal(prs.length, 3);
  assert.equal(prs[0].isLatestRecord, true);
  assert.match(prs[0].bestValue, /156,0 kgf/);

  const exec = buildExecutiveSummaryData(athlete, '2026-12-01', 90);
  assert.equal(exec.periodDays, 90);
  assert.equal(exec.completedWorkouts, 1);
  assert.equal(exec.plannedWorkouts, 2);
  assert.equal(exec.adherencePct, 50);
  assert.equal(exec.avgReadiness, 86);
  assert.equal(exec.totalLoadUa, 300);
  assert.equal(exec.cmjEvolution?.delta, 7.5);
  assert.equal(exec.imtpEvolution?.delta, 26);
});

test('computeCoachRosterTriage prioritizes critical symptom/readiness alerts and counts pending actions', () => {
  const criticalAthlete = makeAthlete({
    id: 'ath-crit',
    name: 'Carlos Mendes',
    competitiveLevel: 'elite',
    wellness: [
      {
        id: 'w1',
        date: '2026-12-01',
        readinessScore: 42,
        soreness: 6,
        sorenessType: 'symptom',
        sorenessRegions: ['Joelho (Dir.)'],
        fatigue: 7,
        sleep: 5.5,
        stress: 6,
        mood: 4,
      },
    ] as any,
    workouts: [
      { id: 'wk-today', date: '2026-12-01', status: 'completed' }, // pending RPE
    ] as any,
  });

  const steadyAthlete = makeAthlete({
    id: 'ath-ok',
    name: 'Ana Paula',
    competitiveLevel: 'amador',
    wellness: [
      { id: 'w-old', date: '2026-11-22', readinessScore: 82 }, // missing check-in today + inactive >=5d
    ] as any,
    workouts: [
      { id: 'wk-plan', date: '2026-12-01', status: 'planned' },
    ] as any,
  });

  const restDayAthlete = makeAthlete({
    id: 'ath-rest',
    name: 'Lucas Folga',
    wellness: [{ id: 'w-rest', date: '2026-12-01' }].slice(0, 0) as any,
    workouts: [{ id: 'wk-missed', date: '2026-12-01', status: 'missed' }] as any,
  });

  const externalOnlyAthlete = makeAthlete({
    id: 'ath-ext',
    name: 'Paula Quadra',
    wellness: [],
    workouts: [],
    externalSessions: [{ id: 'ext-1', date: '2026-12-01', type: 'Jogo', rpe: 7, durationMinutes: 60 }] as any,
  });

  const triage = computeCoachRosterTriage(
    [steadyAthlete, criticalAthlete, restDayAthlete, externalOnlyAthlete],
    '2026-12-01',
  );
  assert.equal(triage.counts.all, 4);
  assert.equal(triage.counts.elite, 1);
  assert.equal(triage.counts.criticalAlerts, 1);
  // Only steadyAthlete (planned workout today) and externalOnlyAthlete (external session today) count as missingCheckin
  assert.equal(triage.counts.missingCheckin, 2);
  assert.equal(triage.counts.scheduledToday, 3);
  assert.equal(triage.counts.completedToday, 1);
  assert.equal(triage.counts.retentionRisk, 1);
  // Critical athlete must be sorted first
  assert.equal(triage.rows[0].id, 'ath-crit');
  assert.ok(triage.rows[0].triageSummary.some((s) => s.includes('Dor Sintoma')));
  assert.ok(triage.rows[0].triageSummary.some((s) => s.includes('Prontidão baixa')));
  assert.ok(triage.rows[0].triageSummary.some((s) => s.includes('PSE pendente')));

  const byId = Object.fromEntries(triage.rows.map((r) => [r.id, r]));
  assert.equal(byId['ath-ok'].isMissingCheckinToday, true);
  assert.ok(byId['ath-ok'].triageSummary.some((s) => s.includes('Sem check-in hoje')));
  assert.equal(byId['ath-ext'].isMissingCheckinToday, true);
  assert.ok(byId['ath-ext'].triageSummary.some((s) => s.includes('Sem check-in hoje')));
  assert.equal(byId['ath-rest'].isMissingCheckinToday, false);
  assert.equal(byId['ath-rest'].requiresCheckinToday, false);
  assert.equal(byId['ath-rest'].triageSummary.some((s) => s.includes('Sem check-in hoje')), false);
});

test('AthleteDashboardPanel and MetricEvolution SSR output expose new symmetry, adherence, PR, and zone sections', () => {
  const athlete = makeAthlete({
    weight: 60,
    assessments: {
      cmj: [
        { id: 'c1', date: '2026-10-01', height: 35 },
        { id: 'c2', date: '2026-12-01', height: 42 },
      ],
      imtp: [
        { id: 'i1', date: '2026-10-01', peakForce: 135, relativePeakForce: 2.25 },
        { id: 'i2', date: '2026-12-01', peakForce: 156, relativePeakForce: 2.6 },
      ],
      isometricStrength: [
        {
          id: 'iso1',
          date: '2026-12-01',
          quadricepsR: 55,
          quadricepsL: 52,
          hamstringsR: 34,
          hamstringsL: 32,
        },
      ],
      bioimpedance: [
        { id: 'b1', date: '2026-10-01', weight: 61.5, fatPercentage: 18.4, muscleMass: 27.5 },
        { id: 'b2', date: '2026-12-01', weight: 60.0, fatPercentage: 17.0, muscleMass: 28.4 },
      ],
    },
    wellness: [
      {
        id: 'w1',
        date: '2026-12-01',
        readinessScore: 88,
        fatigue: 2,
        sleep: 8,
        stress: 2,
        soreness: 1,
        mood: 9,
      },
    ] as any,
    workouts: [
      { id: 'wk1', date: '2026-12-01', status: 'completed', rpe: 6, durationMinutes: 50, name: 'Treino Potência' },
    ] as any,
  });

  const panelHtml = renderToStaticMarkup(
    React.createElement(AthleteDashboardPanel, {
      athlete,
      role: 'coach',
      today: '2026-12-01',
      lbx: React.createElement('div', null, 'LBX'),
      onStartWorkout: () => {},
      onOpenReadiness: () => {},
      onOpenLoad: () => {},
    }),
  );

  assert.match(panelHtml, /Saúde articular, simetria &amp; bioimpedância/);
  assert.match(panelHtml, /Adesão \(28 dias\)/);
  assert.match(panelHtml, /Recordes pessoais &amp; vitrine de evolução/);
  assert.match(panelHtml, /Cartão de evolução/);
  assert.match(panelHtml, /Resumo 30\/90d/);

  const metricHtml = renderToStaticMarkup(
    React.createElement(MetricEvolution, {
      assessments: athlete.assessments,
      athleteWeight: athlete.weight,
      compact: true,
      athleteView: true,
      onOpenAssessments: () => {},
    }),
  );

  assert.match(metricHtml, /Recorde pessoal/);
  assert.match(metricHtml, /Zona forte/);
  assert.match(metricHtml, /Potência vertical alta/);
});

test('buildTriageReminderMessage tailors reminder by highest athlete priority', () => {
  const critAthlete = makeAthlete({
    id: 'ath-crit',
    name: 'Carlos Mendes',
    wellness: [
      { id: 'w1', date: '2026-12-01', readinessScore: 42, soreness: 6, sorenessType: 'symptom' },
    ] as any,
  });
  const missingAthlete = makeAthlete({
    id: 'ath-miss',
    name: 'Ana Paula',
    wellness: [{ id: 'w0', date: '2026-11-20', readinessScore: 80 }] as any,
    workouts: [{ id: 'wk-miss', date: '2026-12-01', status: 'planned' }] as any,
  });
  const restAthlete = makeAthlete({
    id: 'ath-rest-msg',
    name: 'Rafael Souza',
    wellness: [{ id: 'w-recent', date: '2026-11-30', readinessScore: 82 }] as any,
    workouts: [],
    externalSessions: [],
  });
  const pendingRpeAthlete = makeAthlete({
    id: 'ath-rpe',
    name: 'Bruno Lima',
    wellness: [{ id: 'w1', date: '2026-12-01', readinessScore: 85, soreness: 1 }] as any,
    workouts: [{ id: 'wk1', date: '2026-12-01', status: 'completed' }] as any,
  });

  const triage = computeCoachRosterTriage([critAthlete, missingAthlete, restAthlete, pendingRpeAthlete], '2026-12-01');
  const byId = Object.fromEntries(triage.rows.map((r) => [r.id, r]));

  assert.match(buildTriageReminderMessage(byId['ath-crit']), /dor sintoma/i);
  assert.match(buildTriageReminderMessage(byId['ath-miss']), /check-in rápido de Prontidão/i);
  assert.match(buildTriageReminderMessage(byId['ath-rest-msg']), /sessão externa/i);
  assert.match(buildTriageReminderMessage(byId['ath-rpe']), /faltou registrar a PSE/i);
});

test('computeGoalProgress evaluates numeric cycle targets and feeds ExecutiveSummaryData', () => {
  const athlete = makeAthlete({
    weight: 60,
    performanceTargets: {
      cmjTargetCm: 44,
      imtpRelTargetKgfKg: 2.5,
      adherenceTargetPct: 85,
      maxAsymmetryPct: 10,
      targetFatPct: 16,
    },
    assessments: {
      cmj: [{ id: 'c1', date: '2026-12-01', height: 42 }],
      imtp: [{ id: 'i1', date: '2026-12-01', peakForce: 156, relativePeakForce: 2.6 }],
      isometricStrength: [
        { id: 'iso1', date: '2026-12-01', quadricepsR: 55, quadricepsL: 52, hamstringsR: 34, hamstringsL: 32 },
      ],
      bioimpedance: [{ id: 'b1', date: '2026-12-01', weight: 60, fatPercentage: 17.5 }],
    },
    workouts: [
      { id: 'wk1', date: '2026-12-01', status: 'completed', rpe: 6, durationMinutes: 50 },
      { id: 'wk2', date: '2026-11-28', status: 'missed' },
    ] as any,
  });

  const goals = computeGoalProgress(athlete, '2026-12-01');
  assert.equal(goals.length, 5);

  const cmjGoal = goals.find((g) => g.id === 'goal-cmj')!;
  assert.equal(cmjGoal.achieved, false);
  assert.equal(cmjGoal.progressPct, 95);
  assert.match(cmjGoal.note, /Faltam 2\.0 cm/);

  const imtpGoal = goals.find((g) => g.id === 'goal-imtp-rel')!;
  assert.equal(imtpGoal.achieved, true);
  assert.equal(imtpGoal.progressPct, 100);

  const asymGoal = goals.find((g) => g.id === 'goal-asymmetry')!;
  assert.equal(asymGoal.achieved, true);

  const fatGoal = goals.find((g) => g.id === 'goal-fat')!;
  assert.equal(fatGoal.achieved, false);
  assert.match(fatGoal.note, /1\.5 pp acima/);

  const exec = buildExecutiveSummaryData(athlete, '2026-12-01', 90);
  assert.equal(exec.goalProgress.length, 5);
});

test('computePostWorkoutFeedback and PostWorkoutFeedbackModal summarize UA load, week progress, and delta', () => {
  const athlete = makeAthlete({
    workouts: [
      { id: 'wk-prev', date: '2026-11-28', status: 'completed', rpe: 5, durationMinutes: 60 }, // 300 UA
      { id: 'wk-cur', date: '2026-12-01', status: 'planned', name: 'Potência Membros Inferiores' },
    ] as any,
  });
  const completed = {
    id: 'wk-cur',
    date: '2026-12-01',
    status: 'completed' as const,
    name: 'Potência Membros Inferiores',
    rpe: 8,
    durationMinutes: 45,
  };

  const feedback = computePostWorkoutFeedback(athlete, completed, '2026-12-01');
  assert.equal(feedback.sessionLoadUa, 360);
  assert.equal(feedback.avgHistoricalLoadUa, 300);
  assert.equal(feedback.vsAveragePct, 20);
  assert.equal(feedback.weekCompleted, 1);
  assert.equal(feedback.weekScheduled, 1);
  assert.equal(feedback.weekTotalLoadUa, 360);
  assert.match(feedback.guidanceMessage, /alta intensidade/i);

  const modalHtml = renderToStaticMarkup(
    React.createElement(PostWorkoutFeedbackModal, {
      athlete,
      completedWorkout: completed,
      today: '2026-12-01',
      onShareWorkout: () => {},
      onClose: () => {},
    }),
  );
  assert.match(modalHtml, /Treino Registrado/);
  assert.match(modalHtml, /Potência Membros Inferiores/);
  assert.match(modalHtml, /360 UA/);
  assert.match(modalHtml, /\+20% vs\. sua média \(300 UA\)/);
  assert.match(modalHtml, /Compartilhar treino/);
});

test('computeAthleteOnboardingChecklist and AthleteDashboardPanel render onboarding & numeric goal bars', () => {
  const newAthlete = makeAthlete({
    goal: 'Melhorar salto vertical no estadual',
    performanceTargets: { cmjTargetCm: 42 },
    wellness: [],
    workouts: [],
    assessments: {},
  });

  const steps = computeAthleteOnboardingChecklist(newAthlete, false);
  assert.equal(steps.length, 4);
  assert.equal(steps.every((s) => !s.done), true);

  const athleteViewHtml = renderToStaticMarkup(
    React.createElement(AthleteDashboardPanel, {
      athlete: newAthlete,
      role: 'athlete',
      today: '2026-12-01',
      lbx: React.createElement('div', null, 'LBX'),
      onStartWorkout: () => {},
      onOpenReadiness: () => {},
      onOpenLoad: () => {},
    }),
  );
  assert.match(athleteViewHtml, /Primeiros passos no LB Performance \(0\/4\)/);
  assert.match(athleteViewHtml, /Registrar 1ª Prontidão/);

  const coachViewHtml = renderToStaticMarkup(
    React.createElement(AthleteDashboardPanel, {
      athlete: newAthlete,
      role: 'coach',
      today: '2026-12-01',
      lbx: React.createElement('div', null, 'LBX'),
      onStartWorkout: () => {},
      onOpenReadiness: () => {},
      onOpenLoad: () => {},
      onEditGoal: () => {},
    }),
  );
  assert.match(coachViewHtml, /Objetivo &amp; metas do ciclo/);
  assert.match(coachViewHtml, /Salto Vertical \(CMJ\)/);
  assert.match(coachViewHtml, /Editar metas/);
});

