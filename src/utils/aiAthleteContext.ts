import type { Athlete, Workout } from '../types';
import { formatExactMetric } from './chartMetricFormat';
import { resolveImtpEntryMetrics } from './imtpRelativeStrength';
import { metricDateLabel, metricDay } from './metricTimeline';
import { generateComprehensiveReassessmentReport } from './comprehensiveReassessment';
import { summarizeWorkoutsByCycle } from './workoutCycles';
import { buildReassessment, assessmentLabels } from './reassessment';
import { generateAthleteDecisionMatrix } from './decisionMatrixEngine';
import { sessionInternalLoad } from './sessionMetrics';
import { externalLoad } from './externalSessions';
import { calculateACWR, calculateAdvancedMetrics, getAsymmetryStatus, getIQRatioStatus, getInjuryRiskLevel } from '../utils';
import { legacyImtpNeedsReview } from './legacyImtp';
import { formatSorenessSummary } from './wellnessSoreness';

const DAY_NAMES = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseDateMs(d?: string | null): number {
  if (!d) return 0;
  const day = metricDay(d);
  if (day !== null) return day;
  const t = Date.parse(d);
  return Number.isFinite(t) ? t : 0;
}

function formatDateBr(d?: string | null): string {
  if (!d) return '—';
  const day = metricDay(d);
  if (day !== null) return metricDateLabel(day, true);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d.trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : d;
}

function formatDaysList(days?: number[]): string {
  if (!Array.isArray(days) || days.length === 0) return 'Não definidos';
  return days.map((d) => DAY_NAMES[d] ?? String(d)).join(', ');
}

function computeAge(dob?: string): string {
  if (!dob) return 'N/A';
  const parsed = new Date(dob);
  if (Number.isNaN(parsed.getTime())) return 'N/A';
  const now = new Date();
  let age = now.getFullYear() - parsed.getFullYear();
  const m = now.getMonth() - parsed.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < parsed.getDate())) age -= 1;
  return age >= 0 && age < 120 ? `${age} anos` : 'N/A';
}

function safeText(val?: string | null, max = 180): string {
  if (!val || typeof val !== 'string') return '';
  if (val.startsWith('data:')) return '';
  return val.replace(/\s+/g, ' ').trim().slice(0, max);
}

function summarizeWorkoutExercises(w: Workout): string {
  if (!Array.isArray(w.exercises) || w.exercises.length === 0) return 'sem exercícios detalhados';
  return w.exercises
    .slice(0, 8)
    .map((ex) => {
      const doneSets = (ex.performedSets || []).filter((s) => s.isCompleted !== false);
      const pain = typeof ex.painLevel === 'number' && ex.painLevel > 0 ? ` [Dor:${ex.painLevel}/10]` : '';
      if (w.status === 'completed' && doneSets.length > 0) {
        const loads = doneSets
          .map((s) => (s.weight > 0 ? `${s.weight}kg` : s.distance ? `${s.distance}m` : s.timeSeconds ? `${s.timeSeconds}s` : `${s.reps}r`))
          .slice(0, 4)
          .join('/');
        return `${ex.name} (${doneSets.length}x${ex.reps}, exec: ${loads}${pain})`;
      }
      return `${ex.name} (${ex.sets}x${ex.reps}${ex.weight ? ` @ ${ex.weight}` : ''}${pain})`;
    })
    .join('; ') + (w.exercises.length > 8 ? ` (+${w.exercises.length - 8} exerc.)` : '');
}

export function buildFullAthleteChatContext(ath?: Athlete, asOf: string = todayIso()): string {
  if (!ath) {
    return 'Nenhum atleta específico selecionado. O treinador está fazendo perguntas gerais de metodologia, fisiologia, prescrição ou ciências do esporte.';
  }

  const lines: string[] = [];

  // 1. PERFIL E PERIODIZAÇÃO
  lines.push(`ATLETA SELECIONADO (VISÃO 360º COMPLETA — DATA DE REFERÊNCIA: ${formatDateBr(asOf)}):`);
  lines.push(`- Nome: ${ath.name} | Modalidade: ${ath.modality || 'Geral'} | Posição/Categoria: ${ath.position || ath.category || 'N/A'} | Nível: ${ath.competitiveLevel || 'N/A'}`);
  lines.push(`- Idade: ${computeAge(ath.dob)} | Gênero: ${ath.gender === 'F' ? 'Feminino' : 'Masculino'} | Peso: ${ath.weight ? `${formatExactMetric(ath.weight, 1)} kg` : 'N/A'} | Altura: ${ath.height ? `${ath.height} cm` : 'N/A'}`);
  lines.push(`- Objetivo: ${safeText(ath.goal, 200) || 'Não informado'} | Acompanhamento: ${ath.followUpType || 'Padrão'}`);
  lines.push(`- Periodização: ${ath.periodizationStart ? formatDateBr(ath.periodizationStart) : 'N/D'} até ${ath.periodizationEnd ? formatDateBr(ath.periodizationEnd) : 'N/D'} | Modo Torneio: ${ath.isTournamentMode ? 'Ativo' : 'Não'}`);
  lines.push(`- Rotina Semanal: Frequência ${ath.weeklyFrequency ?? (ath.trainingDays?.length || 'N/D')}x/sem | Academia: ${formatDaysList(ath.academyDays || ath.trainingDays)} | Quadra/Campo: ${formatDaysList(ath.courtDays)}`);
  if (ath.historyComplete === false) {
    lines.push(`- Nota de Sincronização: Histórico completo de treinos ainda sincronizando (${ath.historyWorkoutCount ?? 0} treinos no servidor).`);
  }

  // 2. SAÚDE, ANAMNESE, LESÕES, MAPA CORPORAL E EXAMES
  lines.push('');
  lines.push('SAÚDE CLÍNICA, ANAMNESE, LESÕES E EXAMES:');
  lines.push(`- Histórico Geral de Lesões: ${safeText(ath.injuryHistory, 220) || 'Sem histórico geral informado'}`);

  const anamList = [...(ath.anamnesis || [])].sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date));
  if (anamList.length > 0) {
    const an = anamList[0];
    const cardioFlags = Object.entries(an.cardio || {})
      .filter(([k, v]) => typeof v === 'boolean' && v === true && k !== 'continuousMedication')
      .map(([k]) => k);
    lines.push(
      `- Última Anamnese (${formatDateBr(an.date)}): Dor atual=${an.orthopedic?.hasCurrentPain ? `Sim (${an.orthopedic.painLocation || 'local N/I'}, EVA ${an.orthopedic.painLevel}/10)` : 'Não'} | Lesão 12m=${an.orthopedic?.hasInjuryPast12Months ? 'Sim' : 'Não'} | Cirurgia=${an.orthopedic?.hasSurgery ? safeText(an.orthopedic.surgeryDetails, 80) || 'Sim' : 'Não'} | Alertas PAR-Q=${cardioFlags.length > 0 ? cardioFlags.join(', ') : 'Nenhum'} | Medicação=${an.cardio?.continuousMedication ? safeText(an.cardio.medicationDetails, 80) || 'Sim' : 'Não'} | Sono rotina=${an.routine?.sleepHours || 'N/I'} (${an.routine?.sleepQuality || 'N/I'}) | Hidratação=${an.routine?.waterIntake || 'N/I'}`
    );
  }

  if (ath.injuries && ath.injuries.length > 0) {
    ath.injuries.forEach((inj) => {
      lines.push(
        `- Lesão [${inj.status}]: ${inj.location || 'Local N/I'} (${inj.side || 'N/I'}) — ${inj.description || 'Sem descrição'} | Severidade: ${inj.severity || 'N/I'} | Estágio: ${inj.rehabStage || 'N/I'} | Início: ${formatDateBr(inj.startDate || inj.date)}${inj.estimatedReturnDate ? ` | Retorno est.: ${formatDateBr(inj.estimatedReturnDate)}` : ''}${inj.notes ? ` | Obs: ${safeText(inj.notes, 140)}` : ''}`
      );
    });
  } else {
    lines.push('- Lesões Ativas/Registradas: Nenhuma lesão cadastrada.');
  }

  const bodyMap = [...(ath.bodyMapRecords || [])].sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date));
  if (bodyMap.length > 0) {
    lines.push('- Mapa Corporal de Dor (mais recentes):');
    bodyMap.slice(0, 6).forEach((bm) => {
      lines.push(`  • ${formatDateBr(bm.date)}: ${bm.regionName} (${bm.side}) — Dor ${bm.painLevel}/10 | Tipo: ${bm.painType} | Evolução: ${bm.evolution}${bm.notes ? ` (${safeText(bm.notes, 100)})` : ''}`);
    });
  }

  const exams = [...(ath.medicalExams || [])].sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date));
  if (exams.length > 0) {
    lines.push('- Exames e Laudos Médicos:');
    exams.slice(0, 6).forEach((ex) => {
      lines.push(`  • ${formatDateBr(ex.date)}: [${ex.category}] ${ex.title}${ex.notes ? ` — ${safeText(ex.notes, 140)}` : ''}`);
    });
  }

  // 3. PRONTIDÃO & WELLNESS
  const wellnessSorted = [...(ath.wellness || [])].sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date));
  lines.push('');
  lines.push(`PRONTIDÃO & WELLNESS (${wellnessSorted.length} check-ins registrados):`);
  if (wellnessSorted.length > 0) {
    const last7 = wellnessSorted.slice(0, 7);
    const readinessVals = last7.map((w) => w.readinessScore).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const avgReadiness = readinessVals.length > 0 ? Math.round(readinessVals.reduce((a, b) => a + b, 0) / readinessVals.length) : null;
    if (avgReadiness !== null) {
      lines.push(`- Média de Prontidão (últimos ${readinessVals.length} check-ins): ${avgReadiness}%`);
    }
    last7.forEach((w) => {
      const sleepH = w.calculatedSleepHours ?? w.sleep;
      const extras: string[] = [];
      if (w.hrv) extras.push(`HRV:${w.hrv}`);
      if (w.isMatchDay) extras.push('Dia de Jogo');
      if (w.menstrualPhase && w.menstrualPhase !== 'Nenhuma') extras.push(`Ciclo:${w.menstrualPhase}${w.menstrualSymptoms?.length ? `(${w.menstrualSymptoms.join(',')})` : ''}`);
      if (typeof w.psychologicalReadiness === 'number') extras.push(`Psico:${w.psychologicalReadiness}/10`);
      if (typeof w.emotionalReadiness === 'number') extras.push(`Emocional:${w.emotionalReadiness}/10`);
      if (w.psychologyNotes) extras.push(`Nota Psico:${safeText(w.psychologyNotes, 90)}`);
      const sorenessDetail = formatSorenessSummary(w);
      if (sorenessDetail) extras.push(`Detalhe Dor:${safeText(sorenessDetail, 140)}`);
      lines.push(
        `  • ${formatDateBr(w.date)}: Prontidão=${w.readinessScore ?? 'N/A'}% | Sono=${sleepH}h (qual:${w.sleepQuality ?? 'N/A'}/5) | Fadiga=${w.fatigue}/5 | Estresse=${w.stress}/5 | DorMusc=${w.soreness}/5 | Humor=${w.mood}/5${extras.length ? ` | ${extras.join(' | ')}` : ''}`
      );
    });
  } else {
    lines.push('- Nenhum check-in de wellness/prontidão registrado.');
  }

  // 4. CARGA DE TREINO & MONITORAMENTO (ACWR, MONOTONIA, STRAIN, SESSÕES EXTERNAS)
  const workouts = ath.workouts || [];
  const externalSessions = ath.externalSessions || [];
  const acwr = calculateACWR(workouts, externalSessions, asOf);
  const weekly = calculateAdvancedMetrics(workouts, externalSessions, asOf);
  const latestReadiness = wellnessSorted[0]?.readinessScore ?? 80;
  const latestFatigue = wellnessSorted[0]?.fatigue ?? 2;
  const injuryRisk = getInjuryRiskLevel(acwr.ratio, latestFatigue, latestReadiness);

  lines.push('');
  lines.push('MONITORAMENTO DE CARGA INTERNA, ACWR & SESSÕES EXTERNAS:');
  lines.push(
    `- Carga 7 dias (Aguda): ${acwr.acute} UA (Sessões na semana: ${weekly.sessionCount}, Dias com registro: ${weekly.recordedDays}/7) | Carga Crônica (28d média semanal): ${acwr.chronic} UA`
  );
  lines.push(
    `- ACWR: ${acwr.ratio !== null ? `${acwr.ratio} (${acwr.status})` : `${acwr.status} (dias registrados na janela 28d: ${acwr.recordedDays}, sessões sem carga: ${acwr.missingSessions}, baseline>=28d: ${acwr.hasBaseline ? 'Sim' : 'Não'})`}`
  );
  lines.push(
    `- Monotonia 7d: ${weekly.monotony ?? 'N/D (precisa 7 dias completos)'} | Strain 7d: ${weekly.strain ?? 'N/D'} | Índice de Risco Integrado: ${injuryRisk.level} (${injuryRisk.value}/100)`
  );

  const extSorted = [...externalSessions].sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date));
  if (extSorted.length > 0) {
    lines.push(`- Sessões Externas (Quadra/Campo/Jogos — ${extSorted.length} total, últimas ${Math.min(10, extSorted.length)}):`);
    extSorted.slice(0, 10).forEach((s) => {
      const calcLoad = s.load ?? externalLoad(s);
      lines.push(
        `  • ${formatDateBr(s.date)}: [${s.type.toUpperCase()}] ${s.activity || s.type} | Dur: ${s.durationMinutes}min | PSE: ${s.rpe} | Carga: ${calcLoad ?? 'N/A'} UA${s.distanceKm ? ` | Dist: ${s.distanceKm}km` : ''}${s.notes ? ` | Obs: ${safeText(s.notes, 100)}` : ''}`
      );
    });
  } else {
    lines.push('- Sessões Externas (Quadra/Campo/Jogos): Nenhuma registrada.');
  }

  // 5. TREINOS (PENDENTES, CONCLUÍDOS E NÃO REALIZADOS) & ADERÊNCIA POR CICLO
  const cyclesReport = summarizeWorkoutsByCycle(workouts, {
    start: ath.periodizationStart,
    end: ath.periodizationEnd,
  });
  const pendingWorkouts = workouts
    .filter((w) => w.status === 'planned' || w.status === 'in_progress')
    .sort((a, b) => parseDateMs(a.date) - parseDateMs(b.date));
  const completedWorkouts = workouts
    .filter((w) => w.status === 'completed')
    .sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date));
  const missedWorkouts = workouts
    .filter((w) => w.status === 'missed')
    .sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date));

  lines.push('');
  lines.push('TREINOS (PENDENTES, CONCLUÍDOS, NÃO REALIZADOS) & ADERÊNCIA POR CICLO:');
  lines.push(
    `- Resumo Geral: Total=${cyclesReport.totals.total} | Concluídos=${cyclesReport.totals.completed} | Pendentes/Em andamento=${cyclesReport.totals.pending} | Não realizados=${cyclesReport.totals.missed} | Aderência=${cyclesReport.totals.adherencePercent !== null ? `${cyclesReport.totals.adherencePercent}%` : 'N/A'}`
  );
  if (cyclesReport.activePeriodization) {
    const ap = cyclesReport.activePeriodization;
    lines.push(
      `- Periodização Atual (${formatDateBr(ap.start)} a ${formatDateBr(ap.end)}): Total=${ap.total} | Concluídos=${ap.completed} | Pendentes=${ap.pending} | Não realizados=${ap.missed} | Aderência=${ap.adherencePercent !== null ? `${ap.adherencePercent}%` : 'N/A'}`
    );
  }
  if (cyclesReport.cycles.length > 0) {
    lines.push('- Resumo por Ciclo/Fase:');
    cyclesReport.cycles.slice(0, 8).forEach((c) => {
      const reasons = c.missedReasons.length > 0 ? ` | Motivos faltas: ${c.missedReasons.map((r) => `${r.reason}(${r.count})`).join(', ')}` : '';
      lines.push(`  • ${c.phase}: Concluídos=${c.completed}, Pendentes=${c.pending}, Não realizados=${c.missed}, Aderência=${c.adherencePercent ?? 'N/A'}%${reasons}`);
    });
  }

  lines.push(`- Treinos Pendentes / Planejados (${pendingWorkouts.length}):`);
  if (pendingWorkouts.length > 0) {
    pendingWorkouts.slice(0, 12).forEach((w) => {
      const statusLabel = w.status === 'in_progress' ? 'EM ANDAMENTO' : 'PENDENTE';
      lines.push(
        `  • ${formatDateBr(w.date)} [${statusLabel}] ${w.name} (${w.phase || 'Sem ciclo'})${w.prescriptionObjective ? ` | Obj: ${safeText(w.prescriptionObjective, 90)}` : ''} | Prescrito: ${summarizeWorkoutExercises(w)}`
      );
    });
  } else {
    lines.push('  • Nenhum treino pendente.');
  }

  lines.push(`- Treinos Concluídos Recentes (${completedWorkouts.length} total, mostrando últimos ${Math.min(15, completedWorkouts.length)}):`);
  if (completedWorkouts.length > 0) {
    completedWorkouts.slice(0, 15).forEach((w) => {
      const intLoad = sessionInternalLoad(w);
      const extras: string[] = [];
      if (w.feedback) extras.push(`Feedback Atleta: "${safeText(w.feedback, 120)}"`);
      if (w.trainerNotes) extras.push(`Notas Treinador: "${safeText(w.trainerNotes, 120)}"`);
      lines.push(
        `  • ${formatDateBr(w.date)} [CONCLUÍDO] ${w.name} (${w.phase || 'Sem ciclo'}) | Dur: ${w.durationMinutes ?? 'N/I'}min | PSE: ${w.rpe ?? 'N/I'} | Carga Int: ${intLoad ?? 'N/I'} UA | Tonelagem: ${w.totalLoad ?? 0} kg | Exerc: ${summarizeWorkoutExercises(w)}${extras.length ? ` | ${extras.join(' | ')}` : ''}`
      );
    });
  } else {
    lines.push('  • Nenhum treino concluído registrado.');
  }

  lines.push(`- Treinos Não Realizados (${missedWorkouts.length} total, mostrando últimos ${Math.min(12, missedWorkouts.length)}):`);
  if (missedWorkouts.length > 0) {
    missedWorkouts.slice(0, 12).forEach((w) => {
      lines.push(
        `  • ${formatDateBr(w.date)} [NÃO REALIZADO] ${w.name} (${w.phase || 'Sem ciclo'}) | Motivo: ${safeText(w.missedReason, 120) || 'Motivo não informado'}${w.trainerNotes ? ` | Obs: ${safeText(w.trainerNotes, 100)}` : ''}`
      );
    });
  } else {
    lines.push('  • Nenhum treino não realizado registrado.');
  }

  // 6. AVALIAÇÕES FÍSICAS COMPLETAS & REAVALIAÇÕES
  const a = ath.assessments || ({} as Athlete['assessments']);
  const report = generateComprehensiveReassessmentReport(ath);

  lines.push('');
  lines.push(`AVALIAÇÕES FÍSICAS & REAVALIAÇÕES (${report.totalAssessmentsCount} registros totais):`);
  if (report.executiveSummary.pros.length > 0) {
    lines.push(`- Síntese Prós: ${report.executiveSummary.pros.join(' | ')}`);
  }
  if (report.executiveSummary.cons.length > 0) {
    lines.push(`- Síntese Contras/Alertas: ${report.executiveSummary.cons.join(' | ')}`);
  }

  // IMTP
  const imtpSorted = [...(a.imtp || [])].filter((r) => !legacyImtpNeedsReview(r)).sort((x, y) => parseDateMs(y.date) - parseDateMs(x.date));
  if (imtpSorted.length > 0) {
    lines.push(`- IMTP (histórico recente — ${imtpSorted.length} reg.):`);
    imtpSorted.slice(0, 4).forEach((r) => {
      const resolved = resolveImtpEntryMetrics(r, a, ath.weight);
      lines.push(
        `  • ${formatDateBr(r.date)}: Força Máx=${resolved.peakForceKgf !== null ? `${formatExactMetric(resolved.peakForceKgf, 1)} kgf` : 'N/A'} | Força Relativa=${resolved.relativeForce !== null ? `${formatExactMetric(resolved.relativeForce, 2)} kgf/kg` : 'N/A'} | RFD Pico=${r.rfdPeak ?? 'N/A'} | RFD100=${r.rfd100 ?? 'N/A'} | RFD200=${r.rfd200 ?? 'N/A'} | Tempo Pico=${r.timeToPeakForce ?? 'N/A'} ms`
      );
    });
  }

  // Força Isométrica (NUNCA somar Quad + Isquios; mostrar D/E, Assimetrias, Índice I/Q)
  const isoSorted = [...(a.isometricStrength || [])].sort((x, y) => parseDateMs(y.date) - parseDateMs(x.date));
  if (isoSorted.length > 0) {
    lines.push(`- Força Isométrica / Dinamometria (Quadríceps & Isquiotibiais D/E — ${isoSorted.length} reg.):`);
    isoSorted.slice(0, 4).forEach((r) => {
      const qR = r.quadricepsR || 0;
      const qL = r.quadricepsL || 0;
      const hR = r.hamstringsR || 0;
      const hL = r.hamstringsL || 0;
      if (qR > 0 || qL > 0 || hR > 0 || hL > 0) {
        const asymQ = getAsymmetryStatus(qR, qL);
        const asymH = getAsymmetryStatus(hR, hL);
        const iqR = getIQRatioStatus(hR, qR);
        const iqL = getIQRatioStatus(hL, qL);
        lines.push(
          `  • ${formatDateBr(r.date)}: Quad D=${formatExactMetric(qR, 1)} kgf, E=${formatExactMetric(qL, 1)} kgf (Assim: ${asymQ.value}% ${asymQ.status}) | Isquios D=${formatExactMetric(hR, 1)} kgf, E=${formatExactMetric(hL, 1)} kgf (Assim: ${asymH.value}% ${asymH.status}) | Índice I/Q D=${iqR.ratio}% (${iqR.status}), E=${iqL.ratio}% (${iqL.status})`
        );
      } else if (r.halfSquatKgf) {
        lines.push(`  • ${formatDateBr(r.date)}: Meio-Agachamento Isométrico=${formatExactMetric(r.halfSquatKgf, 1)} kgf`);
      }
    });
  }

  // CMJ
  const cmjSorted = [...(a.cmj || [])].sort((x, y) => parseDateMs(y.date) - parseDateMs(x.date));
  if (cmjSorted.length > 0) {
    lines.push(`- CMJ (${cmjSorted.length} reg.):`);
    cmjSorted.slice(0, 4).forEach((r) => {
      lines.push(`  • ${formatDateBr(r.date)}: Altura=${formatExactMetric(r.height)} cm | Potência=${r.power ?? 'N/A'} W | Prof=${r.depth ?? 'N/A'} cm | Voo=${r.flightTime ?? 'N/A'} ms${r.rsi ? ` | RSI=${formatExactMetric(r.rsi, 2)}` : ''}`);
    });
  }

  // Abalakov
  const abkSorted = [...(a.abalakov || [])].sort((x, y) => parseDateMs(y.date) - parseDateMs(x.date));
  if (abkSorted.length > 0) {
    lines.push(`- Salto Abalakov (${abkSorted.length} reg.):`);
    abkSorted.slice(0, 4).forEach((r) => {
      lines.push(`  • ${formatDateBr(r.date)}: Altura=${formatExactMetric(r.height)} cm | Potência=${r.power ?? 'N/A'} W | Voo=${r.flightTime ?? 'N/A'} ms`);
    });
  }

  // Drop Jump
  const djSorted = [...(a.dropJump || [])].sort((x, y) => parseDateMs(y.date) - parseDateMs(x.date));
  if (djSorted.length > 0) {
    lines.push(`- Drop Jump (${djSorted.length} reg.):`);
    djSorted.slice(0, 4).forEach((r) => {
      lines.push(`  • ${formatDateBr(r.date)}: Queda=${r.dropHeight} cm | Salto=${formatExactMetric(r.jumpHeight)} cm | Contato=${r.contactTime ?? 'N/A'} ms | RSI=${formatExactMetric(r.rsi, 2)} | Rigidez=${r.stiffness ?? 'N/A'}`);
    });
  }

  // VO2max
  const vo2Sorted = [...(a.vo2max || [])].sort((x, y) => parseDateMs(y.date) - parseDateMs(x.date));
  if (vo2Sorted.length > 0) {
    lines.push(`- VO₂máx & Capacidade Aeróbica (${vo2Sorted.length} reg.):`);
    vo2Sorted.slice(0, 4).forEach((r) => {
      lines.push(`  • ${formatDateBr(r.date)}: VO₂máx=${formatExactMetric(r.vo2max)} ml/kg/min | VAM=${r.vam ?? r.maxSpeed ?? 'N/A'} km/h | Limiar=${r.thresholdSpeed ?? 'N/A'} km/h | FC Máx=${r.maxHeartRate ?? 'N/A'} bpm | FC Limiar=${r.thresholdHeartRate ?? 'N/A'} bpm`);
    });
  }

  // Speed
  const speedSorted = [...(a.speed || [])].sort((x, y) => parseDateMs(y.date) - parseDateMs(x.date));
  if (speedSorted.length > 0) {
    lines.push(`- Velocidade & Sprint (${speedSorted.length} reg.):`);
    speedSorted.slice(0, 4).forEach((r) => {
      lines.push(`  • ${formatDateBr(r.date)}: 5m=${r.speed5m ?? 'N/A'}m/s (${r.time5m ?? 'N/A'}s) | 10m=${r.speed10m ?? 'N/A'}m/s (${r.time10m ?? 'N/A'}s) | 20m=${r.speed20m ?? 'N/A'}m/s (${r.time20m ?? 'N/A'}s) | 30m=${r.speed30m ?? 'N/A'}m/s (${r.time30m ?? 'N/A'}s)`);
    });
  }

  // Bioimpedância
  const bioSorted = [...(a.bioimpedance || [])].sort((x, y) => parseDateMs(y.date) - parseDateMs(x.date));
  if (bioSorted.length > 0) {
    lines.push(`- Bioimpedância (${bioSorted.length} reg.):`);
    bioSorted.slice(0, 4).forEach((r) => {
      lines.push(`  • ${formatDateBr(r.date)}: Peso=${formatExactMetric(r.weight, 1)} kg | %Gordura=${formatExactMetric(r.fatPercentage, 1)}% | Massa Magra=${formatExactMetric(r.muscleMass, 1)} kg | Visceral=${r.visceralFat ?? 'N/A'} | Hidratação=${r.hydration ?? 'N/A'}%`);
    });
  }

  // Postural
  const posturalSorted = [...(a.postural || [])].sort((x, y) => parseDateMs(y.date) - parseDateMs(x.date));
  if (posturalSorted.length > 0) {
    lines.push(`- Avaliação Postural (${posturalSorted.length} reg.):`);
    posturalSorted.slice(0, 2).forEach((r) => {
      const devs = r.aiDetails?.desvios?.map((d) => `${d.regiao}: ${d.desvio} (${d.gravidade})`).join('; ');
      lines.push(`  • ${formatDateBr(r.date)} [${r.presetType}]: Zonas dor=${r.painZones?.join(', ') || 'Nenhuma'}${devs ? ` | Desvios: ${devs}` : ''}${r.aiDetails?.conclusao ? ` | Conclusão: ${safeText(r.aiDetails.conclusao, 140)}` : ''}`);
    });
  }

  // Agenda de reavaliações pendentes
  try {
    const reass = buildReassessment(ath, asOf);
    if (reass.items.length > 0 || reass.initial.length > 0) {
      lines.push('- Reavaliações Pendentes / Programadas:');
      reass.items.forEach((item) => {
        lines.push(`  • ${assessmentLabels[item.type]}: Prevista para ${item.dueDate ? formatDateBr(item.dueDate) : 'Data a definir'} (última: ${item.lastDate ? formatDateBr(item.lastDate) : 'Nunca'}) — ${item.reason}`);
      });
      if (reass.initial.length > 0) {
        lines.push(`  • Testes iniciais ainda não realizados: ${reass.initial.map((t) => assessmentLabels[t]).join(', ')}`);
      }
    }
  } catch {
    // ignore if reassessment helper lacks optional fields
  }

  // 7. MATRIZ DE DECISÃO LB
  try {
    const matrix = generateAthleteDecisionMatrix(ath, workouts, externalSessions);
    lines.push('');
    lines.push(`MATRIZ DE DECISÃO LB (Status Global: ${matrix.overallStatus.toUpperCase()}):`);
    lines.push(`- Resumo Executivo: ${matrix.executiveSummary}`);
    if (matrix.attentionSignals.length > 0) {
      lines.push('- Sinais de Atenção:');
      matrix.attentionSignals.slice(0, 6).forEach((s) => {
        lines.push(`  • [${s.severity.toUpperCase()}] ${s.title}: ${s.description} → ${s.actionRecommendation}`);
      });
    }
    if (matrix.activeRows.length > 0) {
      lines.push('- Prioridades Ativas na Matriz:');
      matrix.activeRows.slice(0, 8).forEach((row) => {
        lines.push(`  • [${row.priority}] ${row.finding}${row.metricValue ? ` (${row.metricValue})` : ''} — Hipótese: ${row.hypothesis} | Conduta: ${row.conduct || 'N/I'} | Intervenção: ${row.intervention}`);
      });
    }
  } catch {
    // keep chat resilient even if matrix calculation encounters malformed legacy data
  }

  // 8. COMPETIÇÕES & CALENDÁRIO
  const matches = [...(ath.matches || [])].filter((m) => m.status !== 'Cancelado').sort((a, b) => parseDateMs(a.date) - parseDateMs(b.date));
  lines.push('');
  lines.push(`COMPETIÇÕES & JOGOS (${matches.length} ativos):`);
  if (matches.length > 0) {
    const upcoming = matches.filter((m) => m.status === 'Agendado').slice(0, 6);
    const past = matches.filter((m) => m.status === 'Concluído').slice(-5).reverse();
    upcoming.forEach((m) => {
      lines.push(`  • [AGENDADO | Prioridade ${m.priority}] ${formatDateBr(m.date)}${m.time ? ` ${m.time}` : ''}: ${m.title} (${m.type}${m.opponentOrEventName ? ` vs ${m.opponentOrEventName}` : ''}) | Meta Prontidão: ${m.preGameTargetReadiness ?? 'N/I'}%`);
    });
    past.forEach((m) => {
      lines.push(`  • [CONCLUÍDO | Prioridade ${m.priority}] ${formatDateBr(m.date)}: ${m.title} — Resultado: ${m.result || 'N/I'}${m.scoreOrTime ? ` (${m.scoreOrTime})` : ''} | Dur: ${m.durationMinutes ?? 'N/I'}min | PSE Pós: ${m.postRpe ?? 'N/I'} | Carga: ${m.postLoad ?? 'N/I'}`);
    });
  } else {
    lines.push('- Nenhuma competição ou jogo cadastrado.');
  }

  return lines.join('\n');
}
