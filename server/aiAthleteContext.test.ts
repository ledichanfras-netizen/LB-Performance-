import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFullAthleteChatContext } from '../src/utils/aiAthleteContext';
import type { Athlete } from '../src/types';

test('buildFullAthleteChatContext injects complete 360 dossier covering assessments, workouts by status, load, wellness, matrix, and matches', () => {
  const athlete = {
    id: 'mari',
    name: 'Mari Paiva',
    dob: '2002-05-10',
    gender: 'F',
    weight: 60,
    height: 170,
    modality: 'Tênis',
    competitiveLevel: 'elite',
    goal: 'Aumentar potência e reduzir assimetria posterior',
    periodizationStart: '2026-11-01',
    periodizationEnd: '2026-11-30',
    academyDays: [1, 3, 5],
    courtDays: [2, 4, 6],
    injuryHistory: 'Tendinopatia patelar prévia',
    injuries: [
      {
        id: 'inj1',
        date: '2026-10-15',
        location: 'Joelho',
        side: 'Esquerdo',
        description: 'Sobrecarga patelar leve',
        severity: 'Leve',
        status: 'Observação',
        rehabStage: 'Treino Assistido',
      },
    ],
    bodyMapRecords: [
      {
        id: 'bm1',
        date: '2026-11-28',
        regionId: 'knee-l',
        regionName: 'Joelho Esquerdo',
        side: 'Esquerdo',
        painLevel: 3,
        painType: 'Tendão',
        evolution: 'Melhorou',
      },
    ],
    medicalExams: [
      {
        id: 'ex1',
        date: '2026-10-20',
        title: 'Ultrassom Tendão Patelar',
        category: 'Ultrassom',
        fileUrl: 'data:image/png;base64,AAAA',
        fileName: 'usg.png',
        fileType: 'image',
        notes: 'Sem ruptura',
      },
    ],
    wellness: [
      {
        id: 'w1',
        date: '2026-11-29',
        sleep: 7.5,
        fatigue: 2,
        stress: 2,
        soreness: 3,
        mood: 4,
        cognitiveLoad: 2,
        readinessScore: 84,
        hrv: 68,
        menstrualPhase: 'Folicular',
        psychologicalReadiness: 9,
      },
    ],
    workouts: [
      {
        id: 'wk-pending',
        date: '2026-11-30',
        name: 'Sessão A - Potência & Unilateral',
        phase: 'Preparação Específica',
        status: 'planned',
        prescriptionObjective: 'Transferência unilateral',
        exercises: [
          {
            id: 'e1',
            name: 'Agachamento Búlgaro',
            muscleGroup: 'Quadríceps',
            sets: 3,
            reps: '6/lado',
            weight: '24 kg',
          },
        ],
      },
      {
        id: 'wk-done',
        date: '2026-11-27',
        name: 'Sessão B - Força Máxima',
        phase: 'Preparação Específica',
        status: 'completed',
        rpe: 7,
        durationMinutes: 60,
        totalLoad: 1800,
        feedback: 'Boa resposta no quadril',
        exercises: [
          {
            id: 'e2',
            name: 'Trap Bar Deadlift',
            muscleGroup: 'Posterior',
            sets: 4,
            reps: '5',
            weight: '80 kg',
            performedSets: [{ id: 's1', reps: 5, weight: 80, rpe: 7, isCompleted: true }],
          },
        ],
      },
      {
        id: 'wk-missed',
        date: '2026-11-25',
        name: 'Sessão C - Microdose Reativa',
        phase: 'Preparação Específica',
        status: 'missed',
        missedReason: 'Viagem / Competição',
      },
    ],
    externalSessions: [
      {
        id: 'ext1',
        date: '2026-11-28',
        type: 'tecnico',
        activity: 'Treino de Quadra Tênis',
        durationMinutes: 90,
        rpe: 6,
        load: 540,
      },
    ],
    assessments: {
      imtp: [{ id: 'i1', date: '2026-11-29', peakForce: 120, weight: 60, relativePeakForce: 2.0, rfdPeak: 2400 }],
      isometricStrength: [
        { id: 'iso1', date: '2026-11-29', quadricepsR: 52, quadricepsL: 42, hamstringsR: 29, hamstringsL: 21.12 },
      ],
      cmj: [{ id: 'c1', date: '2026-11-29', height: 34.78, power: 2550, depth: 30, flightTime: 530 }],
      dropJump: [{ id: 'd1', date: '2026-11-29', dropHeight: 30, jumpHeight: 21.3, flightTime: 416, contactTime: 185, rsi: 1.35 }],
      vo2max: [{ id: 'v1', date: '2026-11-20', vo2max: 49.5, maxHeartRate: 192, thresholdHeartRate: 174, maxSpeed: 16.5, thresholdSpeed: 14.0, vam: 16.5 }],
      speed: [{ id: 'sp1', date: '2026-11-20', speed10m: 5.4, time10m: 1.85 }],
      bioimpedance: [{ id: 'b1', date: '2026-11-29', weight: 60, fatPercentage: 21.5, muscleMass: 40.2, visceralFat: 3, hydration: 57 }],
    },
    matches: [
      {
        id: 'm1',
        athleteId: 'mari',
        title: 'Torneio Aberto Sul',
        sport: 'Tênis',
        type: 'Torneio / Etapa',
        date: '2026-12-05',
        venueType: 'Fora',
        priority: 'A',
        status: 'Agendado',
        preGameTargetReadiness: 85,
      },
    ],
  } as unknown as Athlete;

  const ctx = buildFullAthleteChatContext(athlete, '2026-11-29');

  assert.match(ctx, /Mari Paiva/);
  assert.match(ctx, /Prontidão=84%/);
  assert.match(ctx, /HRV:68/);
  assert.match(ctx, /Ciclo:Folicular/);
  assert.match(ctx, /PENDENTE.*Sessão A - Potência & Unilateral/);
  assert.match(ctx, /CONCLUÍDO.*Sessão B - Força Máxima.*Carga Int: 420 UA/);
  assert.match(ctx, /NÃO REALIZADO.*Sessão C - Microdose Reativa.*Motivo: Viagem \/ Competição/);
  assert.match(ctx, /Aderência=50%/);
  assert.match(ctx, /Treino de Quadra Tênis/);
  assert.match(ctx, /Quad D=52\.0 kgf, E=42\.0 kgf \(Assim: 19\.2% Crítico\)/);
  assert.match(ctx, /Isquios D=29\.0 kgf, E=21\.12 kgf \(Assim: 27\.2% Crítico\)/);
  assert.match(ctx, /Índice I\/Q D=55\.8% \(Ideal\), E=50\.3% \(Ideal\)/);
  assert.ok(!ctx.includes('144.12'));
  assert.ok(!ctx.includes('data:image/png'));
  assert.match(ctx, /RSI=1\.35/);
  assert.match(ctx, /VO₂máx=49\.5/);
  assert.match(ctx, /MATRIZ DE DECISÃO LB/);
  assert.match(ctx, /Torneio Aberto Sul/);
});
