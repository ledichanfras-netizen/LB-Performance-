import React, { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Circle,
  ClipboardCheck,
  Dumbbell,
  FileBarChart2,
  Scale,
  Share2,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Athlete, WellnessEntry, Workout } from '../types';
import { dashboardSummary, sessionLoad, validNumber } from '../utils/dashboardSummary';
import { metricDateLabel, metricDay } from '../utils/metricTimeline';
import { AthleteAchievementsCard } from './AchievementsPanel';
import MetricEvolution from './MetricEvolution';
import { formatSorenessSummary, normalizeSorenessType } from '../utils/wellnessSoreness';
import {
  computeAdherenceAndLoadTrend,
  computeAthleteOnboardingChecklist,
  computeGoalProgress,
  computePersonalRecords,
  computeSymmetryAndBodySummary,
} from '../utils/performanceInsights';
import { ExecutiveEvolutionModal, ShareEvolutionCardModal } from './EvolutionShareModals';
import { formatDate } from '../utils';

type Props = {
  athlete: Athlete;
  role: 'coach' | 'athlete';
  today: string;
  lbx: React.ReactNode;
  onAddWellness?: () => void;
  onEditWellness?: (entry: WellnessEntry) => void;
  onStartWorkout: (w: Workout) => void;
  onOpenWorkouts?: () => void;
  onOpenReadiness: () => void;
  onOpenLoad: () => void;
  onEditGoal?: () => void;
};

const section = 'lb-dashboard-card border rounded-[2rem] p-5 sm:p-6 min-w-0 shadow-xl';
const action =
  'min-h-11 rounded-xl border border-brand-primary/30 bg-brand-primary/10 px-4 py-3 text-xs font-black text-brand-primary inline-flex items-center justify-center gap-2 hover:bg-brand-primary/20 transition-colors';
const number = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

function Stat({ label, value, note }: { label: string; value: React.ReactNode; note?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-bold text-slate-400">{label}</p>
      <p className="text-xl sm:text-2xl font-black text-white mt-1 break-words tabular-nums">{value}</p>
      {note && <p className="text-xs text-slate-400 mt-1">{note}</p>}
    </div>
  );
}

export default function AthleteDashboardPanel({
  athlete,
  role,
  today,
  lbx,
  onAddWellness,
  onEditWellness,
  onStartWorkout,
  onOpenWorkouts,
  onOpenReadiness,
  onOpenLoad,
  onEditGoal,
}: Props) {
  const [modalOpen, setModalOpen] = useState<'share' | 'executive' | null>(null);
  const [onboardingDismissed, setOnboardingDismissed] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(`lb_onboarding_dismissed:${athlete.id}`) === '1';
  });
  const [installAck, setInstallAck] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
      (window.navigator as any)?.standalone === true ||
      window.localStorage.getItem('lb_onboarding_install_ack') === '1'
    );
  });

  const data = useMemo(() => dashboardSummary(athlete, today), [athlete, today]);
  const symmetry = useMemo(() => computeSymmetryAndBodySummary(athlete), [athlete]);
  const adherence = useMemo(() => computeAdherenceAndLoadTrend(athlete, today), [athlete, today]);
  const records = useMemo(() => computePersonalRecords(athlete), [athlete]);
  const goalProgress = useMemo(() => computeGoalProgress(athlete, today), [athlete, today]);
  const onboardingSteps = useMemo(
    () => computeAthleteOnboardingChecklist(athlete, installAck),
    [athlete, installAck],
  );
  const completedOnboarding = onboardingSteps.filter((s) => s.done).length;

  const wellness = data.todayWellness;
  const isAthlete = role === 'athlete';
  const hasWorkoutOrExternalToday =
    data.todayWorkouts.some((w) => w.status !== 'missed') ||
    (athlete.externalSessions || []).some((s) => s.date && s.date.startsWith(today));
  const latestLoad = data.latestSession ? sessionLoad(data.latestSession) : null;
  const sleep =
    wellness?.sleepHoursFormatted ||
    (validNumber(wellness?.calculatedSleepHours)
      ? `${Math.floor(wellness.calculatedSleepHours)}h ${Math.round((wellness.calculatedSleepHours % 1) * 60)}min`
      : validNumber(wellness?.sleep)
      ? `${number(wellness.sleep)}h`
      : 'Não informado');

  const friendlyReadinessHint = useMemo(() => {
    if (!wellness || !validNumber(wellness.readinessScore)) return null;
    if (normalizeSorenessType(wellness.sorenessType) === 'symptom' && (wellness.soreness || 0) > 0) {
      return 'Você sinalizou dor sintoma hoje: avise seu treinador antes de esforços máximos.';
    }
    if (wellness.readinessScore >= 80) {
      return 'Ótima prontidão para aproveitar a sessão principal com qualidade.';
    }
    if (wellness.readinessScore >= 60) {
      return 'Prontidão moderada: capriche no aquecimento e ajuste o ritmo se necessário.';
    }
    return 'Sinais de fadiga hoje: priorize execução técnica, hidratação e recuperação.';
  }, [wellness]);

  const weeklyLoadTrendNote = useMemo(() => {
    if (adherence.weeklyLoadDeltaPct === null) return `${data.loadCoverage} de ${data.sessionCount} sessões com PSE e duração`;
    const sign = adherence.weeklyLoadDeltaPct > 0 ? '+' : '';
    return `${sign}${adherence.weeklyLoadDeltaPct}% vs. média 4 sem · ${data.loadCoverage}/${data.sessionCount} com PSE`;
  }, [adherence.weeklyLoadDeltaPct, data.loadCoverage, data.sessionCount]);

  return (
    <div className="lb-dashboard-panel space-y-6 min-w-0">
      <header className="flex flex-wrap justify-between items-start gap-3 pb-3 border-b border-slate-800">
        <div>
          <p className="text-xs font-black uppercase tracking-widest text-brand-primary">
            LB Performance · {isAthlete ? 'Meu dia' : 'Painel do atleta'}
          </p>
          <h2 className="text-xl sm:text-2xl font-black text-white mt-2 break-words">
            {isAthlete ? `Olá, ${(athlete.name || 'Atleta').split(' ')[0]}` : athlete.name}
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {athlete.modality || 'Modalidade não informada'}
            {adherence.activeStreakDays > 0 ? ` · ${adherence.activeStreakDays}d de sequência ativa` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-400 inline-flex gap-2 items-center mr-1">
            <CalendarDays className="w-4 h-4" />
            {metricDateLabel(metricDay(today)!, true)}
          </span>
          <button
            type="button"
            onClick={() => setModalOpen('share')}
            className={action}
          >
            <Share2 className="w-4 h-4" />
            <span>Cartão de evolução</span>
          </button>
          {!isAthlete && (
            <button
              type="button"
              onClick={() => setModalOpen('executive')}
              className={action}
            >
              <FileBarChart2 className="w-4 h-4" />
              <span>Resumo 30/90d</span>
            </button>
          )}
        </div>
      </header>

      {isAthlete && !onboardingDismissed && completedOnboarding < onboardingSteps.length && (
        <section data-tone="onboarding" className={section}>
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-black text-white uppercase inline-flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-brand-primary" />
                Primeiros passos no LB Performance ({completedOnboarding}/{onboardingSteps.length})
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Complete este guia rápido para liberar todo o acompanhamento de carga e evolução.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setOnboardingDismissed(true);
                if (typeof window !== 'undefined') {
                  window.localStorage.setItem(`lb_onboarding_dismissed:${athlete.id}`, '1');
                }
              }}
              aria-label="Dispensar primeiros passos"
              className="p-2 rounded-xl border border-slate-700/60 text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {onboardingSteps.map((step) => (
              <div
                key={step.id}
                className="rounded-2xl border border-slate-700/40 bg-slate-900/35 p-3.5 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {step.done ? (
                    <CheckCircle2 className="w-4 h-4 text-brand-primary shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className={`text-xs font-black ${step.done ? 'line-through text-slate-400' : 'text-white'}`}>
                      {step.title}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{step.description}</p>
                  </div>
                </div>
                {!step.done && step.id === 'readiness' && onAddWellness && (
                  <button
                    type="button"
                    onClick={onAddWellness}
                    className="shrink-0 text-[11px] font-black text-brand-primary hover:underline py-1"
                  >
                    Preencher
                  </button>
                )}
                {!step.done && step.id === 'workout' && onOpenWorkouts && (
                  <button
                    type="button"
                    onClick={onOpenWorkouts}
                    className="shrink-0 text-[11px] font-black text-brand-primary hover:underline py-1"
                  >
                    Ver treinos
                  </button>
                )}
                {!step.done && step.id === 'install' && (
                  <button
                    type="button"
                    onClick={() => {
                      setInstallAck(true);
                      if (typeof window !== 'undefined') {
                        window.localStorage.setItem('lb_onboarding_install_ack', '1');
                        window.localStorage.removeItem('lb_pwa_banner_dismissed');
                      }
                    }}
                    className="shrink-0 text-[11px] font-black text-brand-primary hover:underline py-1"
                  >
                    Concluir
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="lb-day-cards grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        <section data-tone="readiness" className={`${section} ${isAthlete ? 'order-2' : ''}`}>
          <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
            <h3 className="text-sm font-black text-white uppercase inline-flex gap-2 items-center">
              <Activity className="w-4 h-4 text-brand-primary" />
              {isAthlete ? 'Como você está hoje?' : 'Prontidão de hoje'}
            </h3>
            <span className="text-xs font-bold text-slate-400">
              {wellness ? 'Respondida hoje' : hasWorkoutOrExternalToday ? 'Pendente hoje' : 'Opcional (sem treino)'}
            </span>
          </div>
          {wellness ? (
            <>
              <div className="grid grid-cols-2 gap-4">
                <Stat
                  label="Prontidão"
                  value={validNumber(wellness.readinessScore) ? `${number(wellness.readinessScore)}%` : 'Não calculada'}
                />
                <Stat label="Sono informado" value={sleep} />
              </div>
              <div className="grid grid-cols-2 gap-3 mt-5 pt-4 border-t border-slate-800">
                <Stat label="Fadiga" value={validNumber(wellness.fatigue) ? `${wellness.fatigue}/10` : '—'} />
                <Stat
                  label="Dor muscular"
                  value={validNumber(wellness.soreness) ? `${wellness.soreness}/10` : '—'}
                  note={formatSorenessSummary(wellness) || undefined}
                />
              </div>
              {friendlyReadinessHint && (
                <p className="text-xs text-slate-300 mt-4 pt-3 border-t border-slate-800/70">
                  {friendlyReadinessHint}
                </p>
              )}
              <details className="mt-3 text-xs text-slate-400">
                <summary className="cursor-pointer py-2 font-bold text-brand-primary">Ver respostas e sintomas</summary>
                <div className="space-y-2 mt-2">
                  <p>
                    Estresse: {wellness.stress ?? '—'}/10 · Qualidade do sono: {wellness.sleepQuality ?? '—'}/10
                  </p>
                  {wellness.soreness > 0 && formatSorenessSummary(wellness) && (
                    <p
                      className={
                        normalizeSorenessType(wellness.sorenessType) === 'symptom'
                          ? 'text-rose-300 font-bold'
                          : 'text-amber-300 font-bold'
                      }
                    >
                      Detalhe da dor: {formatSorenessSummary(wellness)}
                    </p>
                  )}
                  {athlete.gender === 'F' && wellness.menstrualPhase && wellness.menstrualPhase !== 'Nenhuma' && (
                    <p>Fase informada: {wellness.menstrualPhase}</p>
                  )}
                  {athlete.gender === 'F' && !!wellness.menstrualSymptoms?.length && (
                    <p>Sintomas informados: {wellness.menstrualSymptoms.join(', ')}</p>
                  )}
                </div>
              </details>
            </>
          ) : (
            <p className="text-sm text-slate-400">
              {hasWorkoutOrExternalToday
                ? isAthlete
                  ? 'Preencha sua prontidão para compartilhar como está se sentindo hoje antes da sessão.'
                  : 'O atleta tem treino ou sessão externa hoje e ainda não respondeu à prontidão.'
                : isAthlete
                ? 'Sem treino programado hoje. Caso faça alguma sessão externa, registre sua prontidão antes.'
                : 'Sem treino ou sessão externa registrada hoje — check-in opcional neste dia.'}
            </p>
          )}
          <div className="flex flex-wrap gap-2 mt-4">
            {isAthlete && onAddWellness && (
              <button
                className={action}
                onClick={() => (wellness && onEditWellness ? onEditWellness(wellness) : onAddWellness())}
              >
                {wellness ? 'Atualizar prontidão' : 'Responder prontidão'}
              </button>
            )}
            <button className={action} onClick={onOpenReadiness}>
              Histórico de prontidão
            </button>
          </div>
        </section>

        <section data-tone="training" className={`${section} ${isAthlete ? 'order-1' : ''}`}>
          <h3 className="text-sm font-black text-white uppercase inline-flex gap-2 items-center mb-4">
            <Dumbbell className="w-4 h-4 text-brand-primary" />
            {isAthlete ? 'Seu treino de hoje' : 'Treinos de hoje'}
          </h3>
          {data.todayWorkouts.length ? (
            <div className="space-y-3">
              {data.todayWorkouts.map((w) => (
                <div key={w.id} className="rounded-2xl bg-slate-900/50 border border-slate-800 p-4 min-w-0">
                  <div className="flex flex-wrap justify-between gap-2">
                    <p className="text-sm font-black text-white break-words">{w.name || 'Treino'}</p>
                    <span
                      className={`text-xs font-bold ${
                        w.status === 'missed'
                          ? 'text-amber-400'
                          : w.status === 'completed'
                          ? 'text-emerald-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {w.status === 'completed'
                        ? 'Concluído'
                        : w.status === 'in_progress'
                        ? 'Em andamento'
                        : w.status === 'missed'
                        ? 'Não realizado'
                        : 'Prescrito'}
                    </span>
                  </div>
                  {w.phase && <p className="text-xs text-slate-400 mt-2">{w.phase}</p>}
                  {w.status === 'missed' && w.missedReason && (
                    <p className="text-xs text-amber-300 mt-2 whitespace-pre-wrap break-words">
                      Motivo: {w.missedReason}
                    </p>
                  )}
                  {w.trainerNotes && (
                    <p className="text-xs text-slate-300 mt-2 whitespace-pre-wrap break-words">{w.trainerNotes}</p>
                  )}
                  {isAthlete && (w.status === 'planned' || w.status === 'in_progress') && (
                    <button className={`${action} mt-3`} onClick={() => onStartWorkout(w)}>
                      {w.status === 'in_progress' ? 'Continuar treino' : 'Iniciar treino'}
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-400">Nenhum treino prescrito para hoje.</p>
          )}
          {onOpenWorkouts && (
            <button className={`${action} mt-4`} onClick={onOpenWorkouts}>
              {isAthlete ? 'Meus treinos' : 'Ver / prescrever treinos'}
            </button>
          )}
          {data.latestSession && (
            <div className="mt-5 pt-4 border-t border-slate-800 text-xs text-slate-400 space-y-1">
              <p className="font-bold">
                Última sessão concluída · {metricDateLabel(metricDay(data.latestSession.date)!, true)}
              </p>
              <p>
                PSE: {validNumber(data.latestSession.rpe) ? `${data.latestSession.rpe}/10` : 'Não informada'} ·
                Duração:{' '}
                {validNumber(data.latestSession.durationMinutes)
                  ? `${data.latestSession.durationMinutes} min`
                  : 'Não informada'}
              </p>
              <p>Carga interna: {latestLoad === null ? 'Dados incompletos' : `${number(latestLoad)} UA`}</p>
            </div>
          )}
        </section>
      </div>

      {lbx}

      {/* Saúde & Simetria Muscular (Força Isométrica Bilateral D/E, Índice I/Q e Bioimpedância) */}
      {(symmetry.isometric || symmetry.bioimpedance) && (
        <section data-tone="symmetry" className={section}>
          <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
            <h3 className="text-sm font-black text-white uppercase inline-flex gap-2 items-center">
              <Scale className="w-4 h-4 text-brand-primary" />
              {isAthlete ? 'Minha simetria e composição corporal' : 'Saúde articular, simetria & bioimpedância'}
            </h3>
            {symmetry.isometric && (
              <span className="text-xs font-bold text-slate-400">
                Status I/Q & Simetria: <strong className="text-white">{symmetry.isometric.overallStatus}</strong>
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {symmetry.isometric && (
              <div className="space-y-3">
                <p className="text-xs font-bold text-slate-400">
                  Força Isométrica Bilateral · {formatDate(symmetry.isometric.date)}
                </p>
                <div className="grid grid-cols-2 gap-4">
                  <Stat
                    label="Quadríceps (D / E)"
                    value={`${number(symmetry.isometric.quadR)} / ${number(symmetry.isometric.quadL)} kgf`}
                    note={`Assimetria ${symmetry.isometric.quadAsymmetry.value}% · ${symmetry.isometric.quadAsymmetry.status}`}
                  />
                  <Stat
                    label="Isquiotibiais (D / E)"
                    value={`${number(symmetry.isometric.hamR)} / ${number(symmetry.isometric.hamL)} kgf`}
                    note={`Assimetria ${symmetry.isometric.hamAsymmetry.value}% · ${symmetry.isometric.hamAsymmetry.status}`}
                  />
                </div>
                <p className="text-xs text-slate-400 pt-2 border-t border-slate-800/70 tabular-nums">
                  Índice I/Q: Direito <strong className="text-white">{symmetry.isometric.iqRight.ratio}%</strong> (
                  {symmetry.isometric.iqRight.status}) · Esquerdo{' '}
                  <strong className="text-white">{symmetry.isometric.iqLeft.ratio}%</strong> (
                  {symmetry.isometric.iqLeft.status})
                </p>
              </div>
            )}

            {symmetry.bioimpedance && (
              <div className="space-y-3">
                <p className="text-xs font-bold text-slate-400">
                  Composição Corporal · {formatDate(symmetry.bioimpedance.date)}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Stat
                    label="Massa corporal"
                    value={symmetry.bioimpedance.weight !== null ? `${number(symmetry.bioimpedance.weight)} kg` : '—'}
                  />
                  <Stat
                    label="% Gordura"
                    value={
                      symmetry.bioimpedance.fatPercentage !== null
                        ? `${number(symmetry.bioimpedance.fatPercentage)}%`
                        : '—'
                    }
                    note={
                      symmetry.bioimpedance.fatDelta !== null
                        ? `${symmetry.bioimpedance.fatDelta > 0 ? '+' : ''}${symmetry.bioimpedance.fatDelta}% vs. anterior`
                        : undefined
                    }
                  />
                  <Stat
                    label="Massa muscular"
                    value={
                      symmetry.bioimpedance.muscleMass !== null
                        ? `${number(symmetry.bioimpedance.muscleMass)} kg`
                        : '—'
                    }
                    note={
                      symmetry.bioimpedance.muscleDelta !== null
                        ? `${symmetry.bioimpedance.muscleDelta > 0 ? '+' : ''}${symmetry.bioimpedance.muscleDelta} kg vs. anterior`
                        : undefined
                    }
                  />
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      <section data-tone="metrics" className={section}>
        <h3 className="text-sm font-black text-white uppercase mb-2">
          {isAthlete ? 'Minha evolução' : 'Avaliações essenciais e evolução'}
        </h3>
        <p className="text-xs text-slate-400 mb-5">
          Último resultado de cada capacidade. Abra o histórico para acompanhar a evolução.
        </p>
        <MetricEvolution
          assessments={athlete.assessments}
          athleteWeight={athlete.weight}
          compact
          athleteView={isAthlete}
        />
      </section>

      <section data-tone="weekly" className={section}>
        <div className="flex flex-wrap justify-between gap-2 mb-5">
          <h3 className="text-sm font-black text-white uppercase inline-flex gap-2 items-center">
            <ClipboardCheck className="w-4 h-4 text-brand-primary" />
            {isAthlete ? 'Minha semana' : 'Resumo da semana'}
          </h3>
          <span className="text-xs text-slate-400">
            {metricDateLabel(data.weekStart)} a {metricDateLabel(data.weekEnd)} · até hoje
          </span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-5">
          <Stat
            label="Treinos concluídos"
            value={`${data.completedCount} de ${data.scheduledCount}`}
            note={
              data.missedCount > 0
                ? `Prescritos até hoje · ${data.missedCount} não realizado(s)`
                : 'Prescritos até hoje'
            }
          />
          <Stat
            label="Adesão (28 dias)"
            value={adherence.adherencePct !== null ? `${adherence.adherencePct}%` : '—'}
            note={
              adherence.activeStreakDays > 0
                ? `${adherence.activeStreakDays}d sequência · ${adherence.completed28d}/${adherence.eligible28d}`
                : adherence.eligible28d > 0
                ? `${adherence.completed28d} de ${adherence.eligible28d} treinos`
                : 'Aguardando treinos'
            }
          />
          <Stat label="Sessões externas" value={data.externalCount} note="Registradas nesta semana" />
          <Stat
            label="Carga interna"
            value={data.load === null ? '—' : `${number(data.load)} UA`}
            note={weeklyLoadTrendNote}
          />
          <Stat label="PSE pendentes" value={data.pendingRpe} note="Sessões já concluídas" />
        </div>
        {data.previousPending > 0 && (
          <p className="text-xs text-slate-400 mt-4">
            {data.previousPending} treino(s) de dias anteriores ainda sem conclusão registrada.
          </p>
        )}
        <details className="mt-5 pt-4 border-t border-slate-800">
          <summary className="text-xs font-black text-brand-primary cursor-pointer py-2">Ver carga diária</summary>
          {data.load === null ? (
            <p className="text-xs text-slate-400 py-4">
              Registre PSE e duração nas sessões concluídas para acompanhar a carga.
            </p>
          ) : (
            <div className="h-48 mt-4 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.dailyLoads} margin={{ left: 0, right: 12, top: 8, bottom: 6 }}>
                  <CartesianGrid vertical={false} stroke="#64748b" opacity={0.2} />
                  <XAxis
                    dataKey="time"
                    tickFormatter={(t) => metricDateLabel(Number(t))}
                    fontSize={11}
                    stroke="#94a3b8"
                    minTickGap={15}
                  />
                  <YAxis width={46} fontSize={11} stroke="#94a3b8" />
                  <Tooltip
                    labelFormatter={(t) => metricDateLabel(Number(t), true)}
                    formatter={(v) => [`${number(Number(v))} UA`, 'Carga interna']}
                    contentStyle={{ background: '#0f172a', borderColor: '#334155', borderRadius: 12 }}
                  />
                  <Bar dataKey="load" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </details>
        <button className={`${action} mt-4`} onClick={onOpenLoad}>
          {isAthlete ? 'Ver minhas cargas' : 'Monitoramento de carga'}
        </button>
      </section>

      {/* Recordes Pessoais & Vitrine de Evolução */}
      {records.length > 0 && (
        <section data-tone="records" className={section}>
          <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
            <div>
              <h3 className="text-sm font-black text-white uppercase inline-flex gap-2 items-center">
                <Award className="w-4 h-4 text-brand-primary" />
                {isAthlete ? 'Meus recordes pessoais' : 'Recordes pessoais & vitrine de evolução'}
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Melhores marcas históricas registradas nas avaliações físicas.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setModalOpen('share')} className={action}>
                <Share2 className="w-4 h-4" />
                <span>Compartilhar evolução</span>
              </button>
              <button type="button" onClick={() => setModalOpen('executive')} className={action}>
                <FileBarChart2 className="w-4 h-4" />
                <span>Relatório 30/90d</span>
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {records.map((rec) => (
              <Stat
                key={rec.id}
                label={rec.label}
                value={rec.bestValue}
                note={`${rec.date}${rec.improvementLabel ? ` · ${rec.improvementLabel}` : ''}`}
              />
            ))}
          </div>
        </section>
      )}

      <AthleteAchievementsCard athlete={athlete} role={role} />

      <section data-tone="goal" className={section}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-black text-white uppercase inline-flex gap-2 items-center">
            <Target className="w-4 h-4 text-brand-primary" />
            {isAthlete ? 'Meu objetivo & metas' : 'Objetivo & metas do ciclo'}
          </h3>
          {!isAthlete && onEditGoal && (
            <button type="button" onClick={onEditGoal} className="text-xs font-black text-brand-primary hover:underline">
              Editar metas
            </button>
          )}
        </div>
        <p className="text-sm text-slate-300 whitespace-pre-wrap break-words">
          {athlete.goal || 'Objetivo ainda não registrado no perfil.'}
        </p>
        {goalProgress.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mt-4 pt-4 border-t border-slate-700/35">
            {goalProgress.map((gp) => (
              <div key={gp.id} className="rounded-2xl border border-slate-700/40 bg-slate-900/30 p-3.5 space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-black text-white">{gp.label}</span>
                  <span className="text-xs font-bold tabular-nums text-brand-primary">
                    {gp.currentDisplay} / {gp.targetDisplay}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-800/70 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      gp.achieved ? 'bg-emerald-400' : 'bg-brand-primary'
                    }`}
                    style={{ width: `${gp.progressPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>{gp.note}</span>
                  <span className="font-bold tabular-nums">{gp.progressPct}%</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {modalOpen === 'share' && (
        <ShareEvolutionCardModal athlete={athlete} today={today} onClose={() => setModalOpen(null)} />
      )}
      {modalOpen === 'executive' && (
        <ExecutiveEvolutionModal athlete={athlete} today={today} onClose={() => setModalOpen(null)} />
      )}
    </div>
  );
}
