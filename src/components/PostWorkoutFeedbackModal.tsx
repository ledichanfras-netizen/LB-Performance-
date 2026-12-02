import React, { useMemo } from 'react';
import { CheckCircle2, Flame, Share2, Sparkles, TrendingUp, X } from 'lucide-react';
import type { Athlete, Workout } from '../types';
import { computePostWorkoutFeedback } from '../utils/performanceInsights';

interface Props {
  athlete: Athlete;
  completedWorkout: Workout;
  today: string;
  onShareWorkout: () => void;
  onClose: () => void;
}

export default function PostWorkoutFeedbackModal({
  athlete,
  completedWorkout,
  today,
  onShareWorkout,
  onClose,
}: Props) {
  const feedback = useMemo(
    () => computePostWorkoutFeedback(athlete, completedWorkout, today),
    [athlete, completedWorkout, today],
  );

  return (
    <div
      className="fixed inset-0 z-[1500] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Resumo pós-treino concluído"
    >
      <div className="bg-slate-900 border border-emerald-500/40 rounded-3xl max-w-md w-full p-5 sm:p-6 space-y-5 shadow-2xl my-auto max-h-[92vh] overflow-y-auto text-white">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6 text-emerald-400" />
            </div>
            <div>
              <p className="text-[11px] font-black uppercase tracking-widest text-emerald-400">
                Treino Registrado
              </p>
              <h3 className="text-lg font-black text-white leading-tight mt-0.5">
                {completedWorkout.name || 'Sessão Concluída'}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-slate-950/70 border border-slate-800 p-3.5">
            <p className="text-[11px] font-bold text-slate-400">Carga desta sessão</p>
            <p className="text-2xl font-black text-emerald-400 tabular-nums mt-1">
              {feedback.sessionLoadUa.toLocaleString('pt-BR')} UA
            </p>
            <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
              PSE {feedback.rpe}/10 × {feedback.durationMinutes} min
            </p>
          </div>
          <div className="rounded-2xl bg-slate-950/70 border border-slate-800 p-3.5">
            <p className="text-[11px] font-bold text-slate-400">Progresso da semana</p>
            <p className="text-2xl font-black text-white tabular-nums mt-1">
              {feedback.weekCompleted} de {feedback.weekScheduled}
            </p>
            <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
              Semana: {feedback.weekTotalLoadUa.toLocaleString('pt-BR')} UA
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-slate-950/60 border border-slate-800 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold text-slate-300">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
              {feedback.vsAveragePct !== null && feedback.avgHistoricalLoadUa !== null
                ? `${feedback.vsAveragePct > 0 ? '+' : ''}${feedback.vsAveragePct}% vs. sua média (${feedback.avgHistoricalLoadUa} UA)`
                : 'Primeira referência de carga registrada'}
            </span>
            {feedback.activeStreakDays > 0 && (
              <span className="inline-flex items-center gap-1 font-black text-amber-300 tabular-nums">
                <Flame className="w-3.5 h-3.5" />
                {feedback.activeStreakDays}d sequência
              </span>
            )}
          </div>
          {feedback.adherence28dPct !== null && (
            <p className="text-xs text-slate-400 tabular-nums">
              Sua adesão nos últimos 28 dias agora está em{' '}
              <strong className="text-white">{feedback.adherence28dPct}%</strong>.
            </p>
          )}
        </div>

        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 flex items-start gap-2.5">
          <Sparkles className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <p className="text-xs text-slate-200 leading-relaxed">{feedback.guidanceMessage}</p>
        </div>

        <div className="flex flex-wrap gap-2.5 pt-1">
          <button
            type="button"
            onClick={onShareWorkout}
            className="flex-1 min-h-11 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-black text-xs px-4 py-2.5 inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Share2 className="w-4 h-4" />
            Compartilhar treino
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs px-4 py-2.5 inline-flex items-center justify-center transition-colors"
          >
            Voltar ao Painel
          </button>
        </div>
      </div>
    </div>
  );
}
